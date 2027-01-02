function createCityLandscape() {
    "use strict";

    const seed = 68213;
    const scenes = {
        riverside: {
            seed, sky: [[.18, "#b1e3ed"], [.30, "#fff0c8"], [.4, "#ffe2aa"]],
            sun: "#fffef1", halo: "#ffdf82", clouds: ["#fff8e9be", "#fffdf5"],
            blocks: ["#b2cbd1", "#74a5b6", "#326680"], haze: "#ffecc7b3",
            glass: ["#478eaa", "#a3d0d6", "#397796"], edge: "#fff2cd", shade: "#164663",
            bridge: "#fff3ce", steel: "#36627a", cables: "#326383a6",
            lights: ["#fffee5", "#c0ebf3"], lit: .12, ferry: .27, river: "#67bbca", wave: "#e6ffffb0"
        },
        afterglow: {
            seed, sky: [[.13, "#f39962"], [.245, "#ffb359"], [.33, "#ffd374"], [.4, "#ffe2aa"]],
            sun: "#fffccc", halo: "#ffac11", clouds: ["#ae4d2e75", "#ffdd9a"],
            blocks: ["#de9064", "#b46242", "#673727"], haze: "#ffcf88a8",
            glass: ["#753724", "#ee883c", "#85422b"], edge: "#ffe3a1", shade: "#4a261f",
            bridge: "#ffcb6b", steel: "#46251f", cables: "#743317ae",
            lights: ["#ffe9a5", "#ffbb72"], lit: .085, ferry: .42, river: "#c47644", wave: "#ffe1a3b0"
        },
        cityDusk: {
            seed, sky: [[.135, "#9c81c8"], [.24, "#df98ce"], [.31, "#fcadbf"], [.38, "#ffc5b3"]],
            wisps: [[.01, .08, .38], [.47, .137, -.17], [.74, .045, -.28], [.92, .182, -.3]],
            blocks: ["#b681b3", "#795a98", "#443965"], haze: "#ffcada94",
            glass: ["#524689", "#d07199", "#53437b"], edge: "#ffbfac", shade: "#2d2554",
            bridge: "#ffd28e", steel: "#3a2e60", cables: "#4a3066c4",
            lights: ["#ffe49d", "#ffbc84"], lit: .23, ferry: .55, river: "#9475b3", wave: "#ffdfefa6"
        },
        neon: {
            seed, sky: [[.14, "#132557"], [.255, "#2c448e"], [.34, "#6a6bad"], [.4, "#c688b1"]],
            sun: "#fff9d5", halo: "#8dcaff", clouds: ["#6b80b936", "#85aeef48"],
            blocks: ["#565e98", "#293f75", "#112049"], haze: "#7880bd55",
            glass: ["#13305c", "#345c95", "#152950"], edge: "#57e2ff", shade: "#0c1936",
            bridge: "#ffce86", steel: "#111734", cables: "#94cdffad",
            lights: ["#ffd58e", "#86e8ff"], lit: .46, ferry: .66, river: "#20396d", wave: "#a1ccff70"
        },
        citySnow: {
            seed, sky: [[.16, "#c2cfe3"], [.27, "#e7ecf4"], [.38, "#ffefe5"]],
            clouds: ["#f1f7ff70", "#ffffffb3"],
            blocks: ["#bcc8d9", "#859cb9", "#4e6a8a"], haze: "#f1f7ffe0",
            glass: ["#6884a3", "#c5d7e6", "#577598"], edge: "#f7fbff", shade: "#314768",
            bridge: "#f6fbff", steel: "#455d7b", cables: "#607e9ed6",
            lights: ["#ffcc83", "#fff1d6"], lit: .15, ferry: .27, river: "#84a8c4", wave: "#edf9ffb0"
        }
    };

    function draw({ ctx, w, h, skyHeight, searchTop, narrow, page, theme, scene }, tools) {
        const { random, field, gradient, circle, shape, glow, stars, twilight, reflectStrip, sunsetReflection, winterSun, snowfall } = tools;
        const dusk = theme === "cityDusk", winter = theme === "citySnow";
        const morning = theme === "riverside" || winter, sunset = theme === "afterglow", night = theme === "neon";
        const lightsOn = dusk || night;
        // Ease from a portrait view to a panorama without moving buildings past one another.
        const wide = Math.max(0, Math.min(1, (w / h - .7) / .8));
        const mix = (portrait, landscape) => portrait + (landscape - portrait) * wide;
        const shore = Math.round(skyHeight * (narrow ? .365 : .385));
        const scale = Math.min(skyHeight / 850, w / 750);
        const bridgeX = w * mix(.128, .17);
        const towerX = w * mix(.856, .792);
        const spireX = w * mix(.948, .887);
        const sunX = w * (morning ? .67 : night ? .27 : mix(.19, .33));
        const sunY = skyHeight * (night ? .122 : morning ? .132 : mix(.225, .26));
        const radius = Math.min(skyHeight * (night ? .032 : .049), w * (sunset ? .048 : .061));

        function rect(color, x, y, width, height) {
            ctx.fillStyle = color;
            ctx.fillRect(x, y, width, height);
        }

        function sunOrMoon() {
            if (night) stars(sunX, sunY, radius, true);
            glow(sunX, sunY, radius * (night ? 3 : 5), scene.halo + (night ? "6e" : "d9"));
            if (night) {
                ctx.save();
                ctx.translate(sunX, sunY);
                ctx.scale(radius, radius);
                shape(scene.sun, "M-.28 -.96 A1 1 0 1 0 .96 .28 A.9 .9 0 0 1 -.28 -.96");
                ctx.restore();
            } else {
                glow(sunX, sunY, radius * 1.6, scene.sun + "91");
                ctx.fillStyle = gradient(sunY, sunY + radius, [[0, scene.sun], [1, morning ? "#fff1be" : "#ffd17b"]]);
                circle(sunX, sunY, radius);
            }
        }

        function sky() {
            if (dusk) return twilight(sunX, shore - skyHeight * .025, scene.wisps);
            if (winter) winterSun(sunX, sunY, radius);
            else sunOrMoon();

            const [cloud, rim] = scene.clouds;
            for (const [x, y, length] of [[.045, .12, .33], [.395, .06, .18], [.73, .195, -.24], [.956, .106, -.36]]) {
                ctx.save();
                ctx.translate(w * x, skyHeight * y);
                ctx.scale(w * length / 100, Math.min(w * .2, skyHeight * .33) / 180);
                ctx.fillStyle = gradient(-18, 2, [[0, cloud], [.8, cloud], [1, rim]]);
                ctx.beginPath();
                ctx.moveTo(-60, 2);
                for (let i = -36; i < 36; i += 8) {
                    const rise = (1 - Math.abs(i) / 40) * (3 + random() * 13);
                    ctx.quadraticCurveTo(i - 4, -rise, i + 5, -rise * .65);
                }
                ctx.lineTo(60, 0);
                ctx.fill();
                shape(rim, "M-37 5 L-10 3 L9 4 Z M14 3 L46 0 L32 2 Z M-12 9 L6 7 L27 7 Z");
                ctx.restore();
            }
            for (let i = 0; i < 15; i++) {
                const x = random() * w, y = skyHeight * (.065 + random() * .25);
                if (Math.abs(x - w / 2) < w * .20 && y > skyHeight * .17) continue;
                if (Math.abs(x - sunX) < w * .075 + radius && Math.abs(y - sunY) < radius) continue;
                ctx.beginPath();
                ctx.ellipse(x, y, w * (.01 + random() * .05), scale * (.3 + random() * .7), -.018, 0, 2 * Math.PI);
                ctx.fillStyle = i % 3 ? cloud : rim;
                ctx.fill();
            }
        }

        function district(heightScale, layer) {
            const buildings = [];
            // Keep the centre open for the title when a taller search bar lifts the shore.
            const lowRise = Math.min(skyHeight * .058, Math.max(skyHeight * .018, shore - h * .295));
            const gap = mix(.23, .11);
            const unit = Math.min(skyHeight * .045, w * .063) * (.48 + layer * .35);
            for (let x = -unit; x < w;) {
                const width = unit * (.4 + random());
                const side = Math.min(x < w / 2 ? .4 : 1, Math.max(0, (Math.abs(x / w - .5) - gap) * 5));
                const height = (lowRise + skyHeight * .148 * side) * (.23 + random() ** 2 * .77) * heightScale;
                buildings.push([x, width, height, random()]);
                x += width * (.77 + random() * .34);
            }
            return buildings;
        }

        // Neighbouring windows on one floor tend to share the same light.
        function windowRow(left, right, y, pitch, height) {
            const lit = scene.lit * 2 * random();
            const color = scene.lights[random() < .4 ? 1 : 0];
            for (let x = left; x < right; x += pitch) {
                if (random() < lit) rect(color, x, y, pitch * .6, height);
            }
        }

        function skyline(buildings, layer) {
            const base = scene.blocks[layer];
            const pitch = Math.max(2.5, scale * (3 + layer));
            for (const [x, width, height, roof] of buildings) {
                const y = shore - height;
                rect(base, x, y, width, height);
                if (roof < .65) rect(base, x + width * .18, y - height * .07, width * .62, height * .08);
                if (roof < .2) rect(base, x + width * .35, y - height * .19, scale, height * .15);
                if (!layer) continue;
                const lightFromRight = x + width / 2 < sunX;
                rect(scene.shade + "66", lightFromRight ? x : x + width * .64, y, width * .36, height);
                rect(scene.edge + "73", lightFromRight ? x + width * .925 : x, y, width * .075, height);
                if (winter) {
                    rect(scene.edge, x, y - scale, width, 2 * scale);
                    if (roof < .65) rect(scene.edge, x + width * .18, y - height * .07 - scale, width * .62, 2 * scale);
                }
                for (let row = y + pitch; row < shore; row += pitch) {
                    if (random() < .3) continue;
                    rect(scene.shade + "4d", x, row, width, pitch * .36);
                    windowRow(x + pitch * .4, x + width - pitch, row, pitch, pitch * .35);
                }
            }
            if (layer < 2) {
                const mist = skyHeight * .105;
                rect(gradient(shore - mist, shore, [[0, "#ffffff00"], [1, scene.haze]]), 0, shore - mist, w, mist);
            }
        }

        function landmarks() {
            const [top, mid, foot] = scene.glass;
            const glass = gradient(-100, 0, [[0, top], [.55, mid], [1, foot]]);
            const trim = night ? "#ffa0dc" : scene.edge;
            const height = Math.min(skyHeight * mix(.245, .30), w * .57);
            const width = Math.min(skyHeight * .08, w * .078);

            // The riverfront's stepped spire and the curved glass tower beside it.
            ctx.save();
            ctx.translate(spireX, shore);
            ctx.scale(width / 100, height / 100);
            shape(scene.shade, "M-34 0 V-58 H-25 V-66 H-16 V-71 H-8 L0 -82 L8 -71 H16 V-66 H25 V-58 H34 V0");
            shape(glass, "M-33 0 V-58 H-24 V-66 H-15 V-71 H1 V0 M7 -65 H18 V-3 H7");
            rect(trim, -1, -88, 2, 18);
            for (let i = 0; i < 4; i++) {
                const y = -72 + i * 7;
                rect(trim, -i * 9 - 7, y, 2, 17);
                rect(trim, -i * 9 - 7, y, 15 + i * 18, .45);
            }
            if (winter) shape(trim, "M-36 -59 H36 V-58 H-36 M-27 -67 H27 V-66 H-27 M-18 -72 H18 V-71 H-18");
            for (let y = -55; y < 0; y += 2) windowRow(-30, 32, y, 6, .7);
            ctx.restore();

            ctx.save();
            ctx.translate(towerX, shore);
            ctx.scale(width / 100, height / 100);
            const tower = new Path2D("M-53 0 Q-29 -50 -25 -93 L20 -100 Q25 -49 52 0 Z");
            ctx.clip(tower);
            rect(glass, -55, -100, 110, 100);
            shape(scene.shade, "M20 -100 Q-19 -60 -4 0 H56 V-100");
            shape(scene.edge + "8c", "M-48 -100 H21 Q-37 -60 -24 0 H-55");
            for (let i = -5; i < 6; i++) rect("#ffffff38", 8 * i, -100, 1, 100);
            for (let y = -96; y < 0; y += 1.6) {
                rect(scene.shade + "4d", -55, y, 110, .45);
                if (y > -91 && random() < scene.lit * 1.7) {
                    rect(scene.lights[y < -54 ? 1 : 0] + "bb", random() * 52 - 30, y, 3 + random() * 24, .45);
                }
            }
            shape(scene.edge, "M20 -100 Q-19 -60 -4 0 H-7 Q-21 -60 20 -100 M-25 -93 L20 -100 L20 -99 L-25 -92");
            shape(scene.edge + "8c", "M-39 -69 L27 -86 L29 -76 L-41 -58 M-45 -54 L30 -73 V-71 L-45 -52");
            if (winter) shape(scene.edge, "M-26 -93 L20 -100 V-98 L-26 -91");
            ctx.restore();

            ctx.save();
            ctx.translate(w * mix(.79, .722), shore);
            ctx.scale(width / 100, height / 100);
            rect(mid, -22, -51, 39, 3);
            if (winter) rect(trim, -23, -52, 41, 1.5);
            rect(glass, -27, -49, 54, 49);
            rect(scene.shade, 5, -49, 22, 49);
            shape(scene.edge + "75", "M-27 -38 L5 -43 V-36 L-27 -31 Z M-27 -29 L5 -34 V-33 L-27 -28 Z");
            rect(trim, -27, -49, 54, .6);
            rect(scene.edge, -27, -49, 2, 49);
            for (let y = -47; y < 0; y += 2) {
                rect(scene.edge + "64", -27, y, 54, .35);
                if (night && random() < .6) rect(trim, random() * 32 - 20, y, 9, .46);
            }
            ctx.restore();
        }

        function waterfront() {
            const bank = new Path2D();
            bank.rect(0, shore - 4 * scale, w, 4 * scale);
            const base = shore - 3 * scale;
            for (let x = 0; x < w; x += 3 * scale) {
                const t = x / w;
                const r = scale * (2.5 + 3.5 * groves(t) + 1.8 * crowns(t));
                if (r < scale) continue;
                const y = base - r * .5;
                bank.moveTo(x + r, y);
                bank.arc(x, y, r, 0, Math.PI * 2);
            }
            if (winter) {
                ctx.save();
                ctx.translate(0, -1.5 * scale);
                ctx.fillStyle = scene.edge;
                ctx.fill(bank);
                ctx.restore();
            }
            ctx.fillStyle = scene.shade;
            ctx.fill(bank);

            if (!lightsOn) return;
            for (let x = 0; x < w; x += 10 * scale) {
                if (dusk && random() < .3) continue;
                const light = scene.lights[random() < .25 ? 1 : 0];
                glow(x, base, scale * (3 + random() * 6), light + (night ? "84" : "53"));
                rect(light, x - 1.4 * scale, base, 2.8 * scale, scale);
            }
        }

        function bridge() {
            ctx.save();
            ctx.translate(bridgeX, shore);
            const rise = skyHeight * mix(.00168, .00242);
            // On phones the deck and lamps take up 21 bridge units below the title.
            const clearance = shore - h * .25 - 25;
            ctx.scale(w * .00255, narrow ? Math.min(rise, Math.max(.7, clearance / 21)) : rise);
            const deck = x => -25 + x * .097;
            const span = mix(65, 80);
            for (const x of [span, 116, 142]) {
                const y = deck(x) + 1;
                rect(scene.steel, x - 1.2, y, 2.4, -y);
            }
            shape(scene.steel, "M158 -8 H164 L173 0 H158 Z");
            const stays = Math.round(mix(7, 12));
            ctx.beginPath();
            for (const side of [-1, 1]) {
                for (let i = 0; i <= stays; i++) {
                    const t = i / stays;
                    const x = side * (16 + (span - 16) * t);
                    ctx.moveTo(0, -72 - 27 * t);
                    ctx.lineTo(x, deck(x) + .5);
                }
            }
            ctx.lineWidth = .39;
            ctx.strokeStyle = scene.cables;
            ctx.stroke();
            ctx.save();
            ctx.scale((morning ? -1 : 1) * Math.min(1, 2 * skyHeight / w), 1);
            shape(scene.steel, "M-12 0 L-2 -100 H2 L12 0 H8 L0 -70 L-8 0 Z M-14 0 V-4 H14 V0");
            shape(scene.bridge, "M-12 -4 L-2 -100 H-.4 L-10 -4 M2 -97 L10 -4 H8 M-12 -4 H12 V-3 H-12");
            shape(scene.shade, "M0 -95 L1 -77 H-1 Z M0 -70 L-9 -4 H-8 M3 -80 L12 -4 H11");
            if (winter) rect(scene.bridge, -2.6, -101, 5.2, 2);
            ctx.restore();
            shape(scene.steel, "M-73 -32 L164 -9 L164 -7 L-73 -27 Z");
            shape(scene.bridge, "M-73 -32 L164 -9 V-8.5 L-73 -30.5");
            if (winter) shape(scene.bridge, "M-73 -34 L164 -10 V-8.8 L-73 -31 Z");
            shape(scene.shade, "M-73 -28 L164 -7.6 V-7 L-73 -27");
            for (let i = -67; i < 158; i += 6) {
                const y = deck(i);
                rect(scene.steel, i, y - 2, .27, 2.3);
                rect(scene.lights[0], i - .2, y - 2, 1.1, .56);
                if (lightsOn) glow(i, y - 2, 2.4, "#ffb95c83");
            }
            rect(night ? "#ff717a" : scene.bridge, -1, -101, 2, 1);
            ctx.restore();
        }

        function river() {
            const depth = h * (narrow ? .545 : .607) - shore;
            // Break the actual skyline into short rippling reflections.
            for (let i = 0; i < depth; i++) {
                const t = i / depth;
                const shift = (random() - .5) * (3 + 36 * t) * scale;
                const distance = i * .9 + (random() - .5) * (1.7 + 27 * t) * scale;
                reflectStrip(shore - 1 - distance, shore + i, shift);
            }
            rect(gradient(shore, shore + depth, [[0, scene.river + "78"], [.39, scene.river + "ce"], [1, page]]),
                0, shore, w, h - shore);
            for (let i = 0; i < w * 1.25; i++) {
                const t = random() ** 2;
                ctx.globalAlpha = .7 * (1 - t);
                rect(i % 3 ? scene.wave : scene.shade, random() * w, shore + t * depth, (3 + random() * 29) * (.35 + t), .5 + t);
            }

            function reflection(x, color, fromSky = false) {
                const spread = fromSky ? radius : 12 * scale;
                const bright = fromSky || lightsOn;
                ctx.globalAlpha = 1;
                if (sunset && fromSky) sunsetReflection(x, shore, spread, depth);
                else if (bright) glow(x, shore + spread, spread * 3, color + (fromSky ? "38" : "53"));
                for (let i = 0; i < spread * 6; i++) {
                    const t = random() ** 1.35;
                    ctx.globalAlpha = (1 - t) * (bright ? 1 : .2);
                    const length = (2 + random() * 12) * scale;
                    const center = x + (random() - random()) * spread * (.6 + t);
                    rect(color, center - length / 2, shore + depth * t, length, .6 + t);
                }
            }
            if (scene.sun) reflection(sunX, scene.sun, true);
            reflection(bridgeX, scene.bridge);
            reflection(towerX, scene.edge);
            reflection(spireX, scene.lights[0]);
            ctx.globalAlpha = 1;
        }

        function ferry() {
            const offset = Math.min(skyHeight * (narrow ? .025 : .033), (searchTop - shore) * .72);
            ctx.save();
            ctx.translate(w * scene.ferry, shore + offset);
            // The mast rises 25 units above the waterline. Leave a gap below the quay.
            const size = Math.min(skyHeight / 850, w / 640, offset / 28);
            ctx.scale(size, size);
            shape(scene.shade + "91", "M-37 0 H35 L28 3 H-24 Z M-32 4 H20 L-5 6 Z");
            shape(scene.wave, "M-105 4 L-31 -1 L-12 1 L-58 5 L-38 3 M-80 9 L-24 4 L-51 8 M24 1 L41 -2 L34 1");
            shape(scene.bridge + "94", "M-21 2 H18 L-4 3 Z M-8 5 H24 L9 6 Z M-28 7 H3 L-17 8 Z");
            shape(scene.shade, "M-39 -8 L43 -9 L34 0 H-34 Z M-24 -8 V-15 H23 L31 -8 M6 -15 V-20 H17 L20 -15");
            rect(scene.bridge, -34, -16, 59, 1.6);
            rect(scene.edge, -36, -6, 74, 1.4);
            rect(scene.steel, -11, -25, 1.2, 10);
            rect(scene.lights[0], 10, -19, 6, 2);
            rect(scene.lights[0], -12, -25, 3, 1.5);
            for (let i = -21; i <= 22; i += 6) rect(scene.lights[0], i, -13, 4, 3);
            if (lightsOn) glow(17, -18, 10, "#ffbe51cf");
            ctx.restore();
        }

        // Keep the skyline and trees fixed before the sky and windows use random samples.
        const blocks = [1, .82, .4].map(district);
        const groves = field(Math.ceil(w / (32 * scale))), crowns = field(Math.ceil(w / (3 * scale)));
        sky();
        skyline(blocks[0], 0);
        skyline(blocks[1], 1);
        if (sunset) glow(sunX, sunY, radius * 2.5, "#ffcf7280");
        landmarks();
        skyline(blocks[2], 2);
        waterfront();
        bridge();
        river();
        ferry();
        if (winter) snowfall(h * .5);
    }

    return { scenes, draw, skyLimit: { desktop: .425, mobile: .395 } };
}
