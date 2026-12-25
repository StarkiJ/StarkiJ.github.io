"use strict";

const { randomBytes, randomInt } = require("node:crypto");
const Match = require("../../games/node-wars/src/core/match.js");
const maps = require("../../games/node-wars/src/maps/maps.js");
const generator = require("../../games/node-wars/src/maps/generator.js");
const { timings, defaultSettings, HZ } = require("../../games/node-wars/src/core/rules.js");
const { paces } = require("../../games/node-wars/src/core/ai.js");

const grace = 30000;
const swapTimeout = 20000;
const error = (peer, message) => peer.send({ type: "error", message });
const nickname = name => typeof name === "string" ? name.replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 16) : "";

// Peers only need a send(message) method. Room lifetime is independent of the launcher and transport.
function createRooms(libs) {
    const rooms = new Map();
    const peers = new Set();

    function fieldFor(recipe) {
        try {
            const data = generator.fromRecipe(libs, recipe);
            return { data, sides: Object.keys(data.spawns), map: maps.build(libs.graphlib, data) };
        } catch {
            return null;
        }
    }

    function controls({ pace, commandInterval }) {
        const { level, first, interval } = pace ?? {};
        if (typeof level !== "string" || !Object.hasOwn(paces, level) ||
            !timings.commandInterval.valid(commandInterval) ||
            !timings.firstDelay.validTicks(first) || !timings.aiInterval.validTicks(interval)) return null;
        return { pace: { level, first, interval }, commandInterval };
    }

    function snapshot(room, now, events = []) {
        const { tick, sides, nodes, armies, lastCommand, commandTicks, result, peaks, defeats, highlights } = room.match.state;
        return { type: "frame", remaining: Math.max(0, room.start - now), events,
            state: { tick, sides, nodes, armies, lastCommand, commandTicks, result, peaks, defeats,
                ...(result && { highlights }) } };
    }

    function list(peer) {
        peer.send({ type: "list", rooms: [...rooms.values()].map(room => ({
            id: room.id, map: room.field.data.name, host: room.host.name, count: room.members.length,
            capacity: room.field.sides.length, playing: !!room.match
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
                type: "room", id: room.id, players, map: room.field.data,
                commandInterval: room.commandInterval, pace: room.pace, playing: !!room.match, swap: room.swap
            });
        }
        for (const peer of peers) if (!peer.member) list(peer);
    }

    function sendSeat({ room, peer, side, token }) {
        peer?.send({ type: "seat", id: room.id, side, token });
    }

    function resetReady(room) {
        room.swap = null;
        for (const member of room.members) member.ready = member === room.host;
        update(room);
    }

    function changeSide(member, msg, now) {
        const { room, peer, side } = member;
        if (room.match) return error(peer, "开战后不能换阵营");
        const swap = room.swap;
        if (msg.type === "side") {
            if (swap) return error(peer, "请先等待当前换位请求结束");
            if (!room.field.sides.includes(msg.side) || side === msg.side) return error(peer, "无效阵营");
            const target = room.members.find(m => m.side === msg.side);
            if (target) {
                if (!target.peer) return error(peer, "对方正在重连");
                room.swap = { id: ++room.swapId, from: side, to: target.side };
                room.swapUntil = now + swapTimeout;
            } else {
                member.side = msg.side;
                sendSeat(member);
                return resetReady(room);
            }
        } else {
            if (!swap || msg.id !== swap.id || now >= room.swapUntil ||
                (side !== swap.to && side !== swap.from)) return error(peer, "换位请求无效或已过期");
            if (msg.accept === true) {
                const other = room.members.find(m => m.side === swap.from);
                if (side !== swap.to || !other?.peer) return error(peer, "仅对方可以同意换位");
                // Only the sides move. Host privileges and reconnect tokens belong to the members.
                other.side = side;
                member.side = swap.from;
                sendSeat(other);
                sendSeat(member);
                return resetReady(room);
            } else room.swap = null;
        }
        update(room);
    }

    function attach(peer, member, now) {
        if (member.peer) {
            member.peer.member = null;
            member.peer.send({ type: "left", message: "席位已在其他页面恢复" });
        }
        member.peer = peer;
        peer.member = member;
        const { room } = member;
        sendSeat(member);
        update(room);
        if (room.match) peer.send(snapshot(room, now));
    }

    function remove(member) {
        const { room, peer } = member;
        if (peer) {
            peer.member = null;
            peer.send({ type: "left" });
        }
        room.members.splice(room.members.indexOf(member), 1);
        room.swap = null;
        room.match?.release(member.side);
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
        const setup = msg.type === "create" && msg.setup;
        if (msg.type === "create") {
            if (rooms.size >= 24) return error(peer, "房间已达上限");
            let id;
            do { id = String(randomInt(100000, 1000000)); } while (rooms.has(id));
            const settings = setup ? controls(setup) : defaultSettings;
            if (!settings) return error(peer, "无效设置");
            const field = fieldFor(setup ? setup.map : { id: maps.firstMap.id });
            if (!field) return error(peer, "无法生成地图，请检查参数");
            if (setup && !field.sides.includes(setup.side)) return error(peer, "无效阵营");
            room = { id, field, members: [], swapId: 0, ...settings };
            rooms.set(id, room);
        }
        if (!room) return error(peer, "找不到房间，请检查房间号");
        if (room.match) return error(peer, "本局已开始，请等待下一局");
        const side = setup ? setup.side : room.field.sides.find(s => !room.members.some(m => m.side === s));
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
        if (msg.type === "side" || msg.type === "swap") return changeSide(member, msg, now);
        if (msg.type === "order" && room.match) {
            const opening = !room.match.state.tick;
            const { error: reason, order } = room.match.submit(side, msg, { replace: opening, limit: 8 });
            if (reason) return error(peer, reason);
            if (opening && order) peer.send({ type: "opening", from: order.from, to: order.to });
            return;
        }
        if (msg.type === "ready" && !room.match && room.host !== member) {
            member.ready = !member.ready;
            return update(room);
        }
        if (member !== room.host) return error(peer, "仅房主可以操作");
        if (msg.type === "rematch" && room.match?.state.result) {
            room.match = null;
            return resetReady(room);
        }
        if (room.match) return error(peer, "对局已经开始");
        if (msg.type === "settings") {
            const settings = controls(msg);
            if (!settings) return error(peer, "无效设置");
            Object.assign(room, settings);
            return resetReady(room);
        }
        if (msg.type === "map") {
            const field = fieldFor(msg.map);
            if (!field) return error(peer, "无法生成地图，请检查参数");
            const { sides } = field;
            if (sides.length < room.members.length) return error(peer, "地图席位少于当前玩家数");
            room.field = field;
            // Reserve every still-valid choice before reassigning removed sides.
            const free = sides.filter(s => !room.members.some(m => m.side === s));
            for (const m of room.members) {
                if (sides.includes(m.side)) continue;
                m.side = free.shift();
                sendSeat(m);
            }
            return resetReady(room);
        }
        if (msg.type === "start") {
            if (room.swap) return error(peer, "请等待换位请求结束");
            if (room.members.some(m => !m.ready || !m.peer)) return error(peer, "请等待其他玩家准备");
            room.match = new Match(room.field.map, {
                players: room.members.map(m => m.side), pace: room.pace, commandInterval: room.commandInterval
            });
            room.start = now + 3000;
            room.events = [];
            update(room);
            broadcast(room, snapshot(room, now));
        }
    }

    function advance(now) {
        for (const room of rooms.values()) {
            if (room.swap && now >= room.swapUntil) {
                room.swap = null;
                update(room);
            }
            for (const m of [...room.members]) if (!m.peer && now - m.offline >= grace) remove(m);
            const { match } = room;
            if (!room.members.length || !match || match.state.result) continue;
            const { state } = match;
            const target = Math.floor((now - room.start) * HZ / 1000);
            // Bound catch-up after the host wakes up from sleep.
            const until = Math.min(target, state.tick + HZ);
            if (target > until) room.start = now - until * 1000 / HZ;
            let refresh = false;
            while (!state.result && state.tick < until) {
                for (const event of match.step()) {
                    if (["arrive", "intercept", "cut", "reject", "supply", "stop"].includes(event.type)) room.events.push(event);
                }
                if (state.tick % 3 === 0 || state.result) refresh = true;
            }
            if (refresh) broadcast(room, snapshot(room, now, room.events.splice(0)));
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
                m.room.swap = null;
                update(m.room);
            }
        },
        receive, advance
    };
}

module.exports = { createRooms };
