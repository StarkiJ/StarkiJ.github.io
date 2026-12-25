"use strict";

const { randomBytes, randomInt } = require("node:crypto");
const { battlefield, Match } = require("./match.js");
const { commandTiming } = require("../../games/node-wars/src/core/rules.js");
const { paces } = require("../../games/node-wars/src/core/ai.js");

const grace = 30000;
const error = (peer, message) => peer.send({ type: "error", message });
const nickname = name => typeof name === "string" ? name.replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 16) : "";

// Peers only need a send(message) method. Room lifetime is independent of the launcher and transport.
function createRooms(libs) {
    const rooms = new Map();
    const peers = new Set();

    function list(peer) {
        peer.send({ type: "list", rooms: [...rooms.values()].map(room => ({
            id: room.id, map: room.field.data.name, host: room.host.name, count: room.members.length,
            capacity: room.sides.length, playing: !!room.match
        })) });
    }

    function broadcast(room, data) {
        for (const member of room.members) member.peer?.send(data);
    }

    function update(room) {
        if (!room.members.length) rooms.delete(room.id);
        else {
            if (!room.members.includes(room.host)) {
                room.host = room.members.find(m => m.peer) ?? room.members[0];
                room.host.ready = true;
            }
            const players = room.members.map(m => ({
                side: m.side, name: m.name, ready: m.ready, host: m === room.host, online: !!m.peer
            }));
            broadcast(room, {
                type: "room", id: room.id, players, map: room.field.data, interval: room.interval,
                level: room.level, playing: !!room.match
            });
        }
        for (const peer of peers) if (!peer.member) list(peer);
    }

    function attach(peer, member, now) {
        if (member.peer) {
            member.peer.member = null;
            member.peer.send({ type: "left", message: "席位已在其他页面恢复" });
        }
        member.peer = peer;
        peer.member = member;
        const { room, side, token } = member;
        peer.send({ type: "seat", id: room.id, side, token });
        update(room);
        if (room.match) peer.send(room.match.snapshot(now));
    }

    function remove(member) {
        const { room, peer } = member;
        if (peer) {
            peer.member = null;
            peer.send({ type: "left" });
        }
        room.members.splice(room.members.indexOf(member), 1);
        room.match?.orders.delete(member.side);
        update(room);
    }

    function enter(peer, msg, now) {
        let room = rooms.get(msg.id);
        if (msg.type === "resume") {
            const member = room?.members.find(m => m.token === msg.token);
            if (member) return attach(peer, member, now);
            return peer.send({ type: "left", message: "席位已过期，请重新加入" });
        }
        const name = nickname(msg.name);
        if (!name) return error(peer, "请填写昵称");
        if (msg.type === "create") {
            if (rooms.size >= 24) return error(peer, "房间已达上限");
            let id;
            do { id = String(randomInt(100000, 1000000)); } while (rooms.has(id));
            const field = battlefield(libs, { id: "first-encounter" });
            room = { id, field, sides: Object.keys(field.data.spawns), members: [], level: "normal", interval: 0.2 };
            rooms.set(id, room);
        }
        if (!room) return error(peer, "找不到房间，请检查房间号");
        if (room.match) return error(peer, "本局已开始，请等待下一局");
        const side = room.sides.find(s => !room.members.some(m => m.side === s));
        if (!side) return error(peer, "房间已满");
        const member = { room, side, name, ready: !room.host, token: randomBytes(24).toString("hex") };
        room.members.push(member);
        room.host ??= member;
        attach(peer, member, now);
    }

    function receive(peer, msg, now) {
        if (!msg || typeof msg.type !== "string") return error(peer, "无效消息");
        const member = peer.member;
        if (!member) {
            if (["join", "create", "resume"].includes(msg.type)) return enter(peer, msg, now);
            return error(peer, "请先加入房间");
        }
        const { room, side } = member;
        if (msg.type === "leave") return remove(member);
        if (msg.type === "order" && room.match) {
            const reason = room.match.queue(side, msg);
            if (reason) return error(peer, reason);
            if (!room.match.state.tick) peer.send({ type: "opening", from: msg.from, to: msg.to });
            return;
        }
        if (msg.type === "ready" && !room.match && room.host !== member) {
            member.ready = !member.ready;
            return update(room);
        }
        if (member !== room.host) return error(peer, "仅房主可以操作");
        if (msg.type === "rematch" && room.match?.state.result) {
            room.match = null;
            for (const m of room.members) m.ready = m === member;
            return update(room);
        }
        if (room.match) return error(peer, "对局已经开始");
        if (msg.type === "settings") {
            if (typeof msg.level !== "string" || !Object.hasOwn(paces, msg.level) ||
                commandTiming.seconds(msg.interval) !== msg.interval) return error(peer, "无效设置");
            let field;
            try { field = battlefield(libs, msg.map); }
            catch { return error(peer, "无法生成地图，请检查参数"); }
            const sides = Object.keys(field.data.spawns);
            if (sides.length < room.members.length) return error(peer, "地图席位少于当前玩家数");
            Object.assign(room, { field, sides, level: msg.level, interval: msg.interval });
            room.members.forEach((m, i) => {
                if (m.side !== sides[i]) {
                    m.side = sides[i];
                    m.peer?.send({ type: "seat", id: room.id, token: m.token, side: m.side });
                }
                m.ready = m === member;
            });
            return update(room);
        }
        if (msg.type === "start") {
            if (room.members.some(m => !m.ready || !m.peer)) return error(peer, "请等待其他玩家准备");
            room.match = new Match(room, now);
            update(room);
            broadcast(room, room.match.snapshot(now));
        }
    }

    function advance(now) {
        for (const room of rooms.values()) {
            for (const m of [...room.members]) if (!m.peer && now - m.offline >= grace) remove(m);
            const { match } = room;
            if (!room.members.length || !match || match.state.result) continue;
            const bots = room.sides.filter(side => !room.members.some(m => m.side === side));
            if (match.advance(now, bots)) broadcast(room, match.snapshot(now, match.events.splice(0)));
        }
    }

    return {
        connect(peer) { peers.add(peer); list(peer); },
        disconnect(peer, now) {
            peers.delete(peer);
            if (peer.member) {
                const m = peer.member;
                m.peer = peer.member = null;
                m.offline = now;
                update(m.room);
            }
        },
        receive, advance
    };
}

module.exports = { createRooms };
