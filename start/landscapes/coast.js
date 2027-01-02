function createCoastLandscape() {
    "use strict";

    const seed = 529426622;
    const scenes = {
        sail: {
            seed, mist: "#fffcdf",
            sky: [[.2, "#a7e1f6"], [.31, "#e8f8f5"], [.34, "#fff6da"]],
            halo: "#fff8d0ce", disc: "#ffe9a6", haze: "#ffffff94", reflection: "#fff9d584",
            birds: "#36768b", sailReflection: "#fffee09c",
            sails: ["#fffaf0", "#b1d9e4", "#fffef3", "#d4ebef"],
            sea: [[0, "#288ab6"], [.14, "#37b6d1"], [.45, "#65dbd2"], [.78, "#b1eee2"]],
            ripple: ["#1189a33b", "#eaffff6b"],
            cliff: ["#558d7b", "#b4cf87", "#294f66", "#58838a"],
            tower: { wall: "#fffdf4", stripe: "#ed6245", shade: "#407a9b38", edge: "#12456c40", glass: "#a7e1f6", windows: "#234260" },
            beach: ["#c4fff766", "#ffffff83", "#fffef4", "#edcb99", "#ffe5b9"],
            foam: "#ffffffc4"
        },
        sunset: {
            seed, mist: "#ffcd82",
            sky: [[.13, "#faad72"], [.25, "#ffc16b"], [.35, "#ffdf93"]],
            halo: "#ffb01df0", disc: "#fff0a2", haze: "#fff9d19a",
            clouds: ["#bd502c20", "#c95e2e81", "#ffbb5c", "#ffe9a7bf"],
            birds: "#75381e", sailReflection: "#5c2b1895",
            sails: ["#76361f", "#482017", "#be4c22", "#ffd77a"],
            sea: [[0, "#b75a2e"], [.15, "#ef9e50"], [.46, "#b46139"], [.78, "#804434"]],
            ripple: ["#873e2157", "#ffefb8b0"],
            cliff: ["#9f5024", "#ffb848", "#4a2018", "#9e4722"],
            tower: { wall: "#ffe2a1", stripe: "#c04118", shade: "#8e381aaa", edge: "#571e1099", glass: "#ffac38", windows: "#ffdb7a" },
            beach: ["#ffd88b44", "#ffecb775", "#fff6d7", "#df8e51", "#ffd59b"],
            foam: "#fff6cebf"
        },
        coastDusk: {
            seed, mist: "#ffcfcb",
            sky: [[.115, "#aa83ce"], [.225, "#e99ece"], [.3, "#ffb3bf"], [.35, "#ffcebc"]],
            wisps: [[0, .14, .36], [.28, .07, .15], [.72, .052, -.27], [1, .23, -.3], [.055, .221, .17]],
            haze: "#fff1e186", reflection: "#ffd0b8ac",
            sailReflection: "#64417399",
            sails: ["#614270", "#47315e", "#a55281", "#ffd5b0"],
            sea: [[0, "#93609a"], [.10, "#c57fa9"], [.36, "#8072b4"], [.78, "#a39ad4"]],
            ripple: ["#55448c57", "#ffdfef85"],
            cliff: ["#835485", "#f8a3aa", "#3c315b", "#79558a"],
            tower: { wall: "#ffe2d6", stripe: "#c8495b", shade: "#6544927a", edge: "#3b2d6359", glass: "#ffa64b", windows: "#ffe39e" },
            beach: ["#eddafa47", "#ffe6fa73", "#fffbf6", "#c789a7", "#f6bfca"],
            foam: "#fff1f9c2"
        },
        lighthouse: {
            seed, mist: "#fda596",
            sky: [[.19, "#203e75"], [.30, "#3a6094"], [.332, "#8985a5"], [.35, "#fdba99"]],
            halo: "#95ceff80", disc: "#ffedc6", haze: "#ffc7be2e", reflection: "#d5e8ff5c",
            sea: [[0, "#375586"], [.14, "#20477a"], [.48, "#132e54"], [.78, "#101f39"]],
            ripple: ["#06143d59", "#83bcff39"],
            cliff: ["#172b51", "#44618a", "#0c1a35", "#223960"],
            tower: { wall: "#eed6b6", stripe: "#c95344", shade: "#243a63b8", edge: "#0e2145a8", glass: "#ffc16b", windows: "#ffc16b" },
            beach: ["#6fb9df18", "#8dd6f139", "#a3cfe6a6", "#364267", "#242f4d"],
            foam: "#b4e4ff90"
        },
        coastSnow: {
            seed, mist: "#f2f7fa",
            sky: [[.18, "#b9ccd8"], [.28, "#dae5ec"], [.35, "#fff6ed"]],
            birds: "#7892a6", haze: "#edf6fa8c", reflection: "#f8eee482",
            clouds: ["#718fa31c", "#819aad52", "#f7fbffae", "#ffffff75"],
            sea: [[0, "#567c96"], [.16, "#356882"], [.42, "#528fa3"], [.78, "#94bfca"]],
            ripple: ["#1841654f", "#d0ebf486"],
            cliff: ["#b5cde0", "#fcfdff", "#25435b", "#64869c"],
            tower: { wall: "#fffaf3", stripe: "#cf4136", shade: "#5276994f", edge: "#2242674a", glass: "#ffb652", windows: "#ffc575" },
            beach: ["#c6e5f033", "#e2f4fc74", "#f9fcff", "#839daa", "#f9fcff"],
            foam: "#ffffffcd"
        }
    };

    function draw({ ctx, w, h, skyHeight, narrow, dy, page, theme, scene }, tools) {
        const { random, field, gradient, circle, shape, glow, stars, twilight, sunsetReflection, winterSun, snowfall } = tools;
        const day = theme === "sail", sunset = theme === "sunset", night = theme === "lighthouse";
        const dusk = theme === "coastDusk", winter = theme === "coastSnow";
        const horizon = Math.round(skyHeight * (narrow ? .34 : .35));
        const inset = Math.min(.21, Math.max(.14, .18 * w / h));
        const landHeight = Math.min(skyHeight, (w + skyHeight) / 2);
        const [cliff, rim, rock, facet] = scene.cliff;
        const lightX = w * (day || winter ? .65 : inset + .04);
        const radius = Math.min(skyHeight * (sunset ? .061 : .045), w * .073);
        const lightY = sunset ? horizon - radius * .58 : skyHeight * .155;

        // Generate the cliff contours before theme-specific details use the random sequence.
        function contour(points, relief) {
            const width = points.at(-1)[0] - points[0][0];
            const folds = field(Math.ceil(width / 13)), grit = field(width);
            const line = [];
            for (let i = 1; i < points.length; i++) {
                const [a, b] = points[i - 1], [c, d] = points[i];
                for (let x = a; x < c; x++) {
                    const t = line.length / width;
                    const y = b + (d - b) * (x - a) / (c - a);
                    line.push([x, y + relief * (folds(t) + .45 * grit(t))]);
                }
            }
            line.push(points.at(-1));
            return line;
        }

        const bluff = contour([
            [-182, 59], [-125, 48], [-113, 17], [-86, 10], [-81, -5], [-24, -8], [48, -6], [88, -24], [125, -22], [178, -37], [230, -31]
        ], 2);
        const ledge = contour([
            [-210, 76], [-182, 59], [-135, 55], [-104, 45], [-82, 48], [-42, 26], [11, 21], [45, 5], [81, -3], [130, -29], [165, -27], [230, -53]
        ], 3);
        const foot = contour([[-210, 76], [-149, 79], [-111, 74], [-86, 81], [11, 86], [47, 98], [83, 98], [125, 109], [230, 123]], 1.6);
        const cracks = field(93), scrub = field(29);

        function polygon(color, points) {
            ctx.beginPath();
            for (const [x, y] of points) ctx.lineTo(x, y);
            ctx.fillStyle = color;
            ctx.fill();
        }

        function sunOrMoon() {
            if (night) stars(lightX, lightY, radius, true);
            glow(lightX, lightY, radius * 4.5, scene.halo);
            glow(lightX, lightY, radius * 1.6, "#fff9d9a6");
            ctx.fillStyle = gradient(lightY - radius, lightY + radius, [[0, "#fffef3"], [1, scene.disc]]);
            circle(lightX, lightY, radius);
            if (night) {
                ctx.save();
                ctx.translate(lightX, lightY);
                ctx.scale(radius / 50, radius / 50);
                shape("#c3a77324", "M-44 -6 Q-35 -18 -26 -9 T-30 7 Q-21 13 -31 21 Q-42 16 -44 -6 M17 -31 Q29 -37 36 -22 Q32 -12 23 -18 T17 -31");
                circle(-18, 20, 5);
                circle(14, -13, 3);
                ctx.restore();
            }
        }

        function sky() {
            if (dusk) twilight(lightX, horizon, scene.wisps);
            else if (winter) winterSun(lightX, lightY, radius);
            else sunOrMoon();

            // Thin, sunlit streaks above the horizon.
            for (let i = 0; i < 28; i++) {
                const x = random() * w, y = horizon - skyHeight * (.007 + random() * .04);
                ctx.fillStyle = scene.haze;
                ctx.beginPath();
                ctx.ellipse(x, y, w * (.01 + random() * .087), Math.min(w, skyHeight) * (.0006 + random() * .0026), -.012, 0, 2 * Math.PI);
                ctx.fill();
            }
            if (night || dusk) return;
            const clouds = sunset
                ? [[.025, .16, .34], [.304, .105, -.22], [.65, .058, .34], [.98, .227, -.26]]
                : [[.06, .18, .28], [.30, .115, -.13], [.97, .25, -.33], [.685, .297, .17]];
            for (const [x, y, size] of clouds) {
                ctx.save();
                ctx.translate(w * x, skyHeight * y);
                const height = Math.min(w * Math.abs(size), skyHeight * .42);
                if (scene.clouds) {
                    const [top, base, edge, streak] = scene.clouds;
                    ctx.scale(w * size / 100, height / 210);
                    shape(gradient(-18, 3, [[0, top], [.74, base], [1, edge]]),
                        "M-54 2 L-27 -4 Q-23 -10 -13 -8 Q-6 -19 7 -12 L28 -13 L16 -8 Q30 -9 37 -4 L57 -2 L8 2 L-7 0 Z");
                    shape(streak, "M-47 5 L4 2 L-15 5 M8 3 L51 -1 L26 3 M19 8 L42 6 L33 8");
                } else {
                    ctx.scale(w * size / 100, height / 100);
                    // Overlapping lobes share a single soft shadow at the cloud base.
                    ctx.beginPath();
                    ctx.ellipse(0, -1, 55, 2, 0, 0, Math.PI * 2);
                    for (let j = -36; j <= 36; j += 6) {
                        const r = (1 - Math.abs(j) / 42) * (6 + random() * 9);
                        ctx.moveTo(j + r, -r * .62);
                        ctx.arc(j, -r * .62, r, 0, Math.PI * 2);
                    }
                    ctx.fillStyle = gradient(-20, 3, [[0, "#fffef7"], [.68, "#fffdf6cf"], [1, "#e5f4ff42"]]);
                    ctx.fill();
                    shape("#faffffad", "M-43 2 L6 1 L34 3 L-12 4 M20 -5 L59 -6 L36 -4 M-21 5 L27 7 L12 8");
                }
                ctx.restore();
            }
            const flock = winter
                ? [[.16, .294, .58], [.19, .281, .4]]
                : [[.35, .177, 1], [.385, .152, .66], [.406, .174, .52]];
            const span = winter ? Math.max(w, skyHeight * .75) : w;
            for (const [x, y, size] of flock) {
                ctx.save();
                ctx.translate(w * (sunset ? x - .11 : x), skyHeight * y);
                const scale = size * Math.min(span / 800, 1.65);
                ctx.scale(scale, scale);
                shape(scene.birds, "M-10 -3 Q-4 -4 0 0 Q2 -5 10 -6 Q3 -4 0 3 Q-4 -2 -10 -3");
                ctx.restore();
            }
        }

        function sea() {
            const depth = h * .64 - horizon;
            ctx.fillStyle = gradient(horizon, horizon + depth, [...scene.sea, [1, page]]);
            ctx.fillRect(0, horizon, w, depth);
            // Foreshorten distant ripples and spread the path of light towards the shore.
            for (let i = 0; i < w * 1.2; i++) {
                const t = random() ** 2, y = horizon + t * depth;
                const length = (3 + random() * 26) * (.26 + t);
                ctx.fillStyle = scene.ripple[i % 3 ? 1 : 0];
                ctx.fillRect(random() * w, y, length, .45 + t * random() * 1.6);
            }
            // Broken crests grow wider as they approach the beach.
            for (let i = 0; i < w / 8; i++) {
                const t = .03 + random() * .57;
                ctx.save();
                ctx.translate(random() * w, horizon + t * depth);
                ctx.scale((.22 + random() * .9) * (.18 + t), (.2 + t) * depth / 240);
                shape(scene.ripple[0], "M-84 1 Q-37 2 -12 -4 L10 -3 L21 -5 Q44 -2 80 0 L12 2 L29 5 Z");
                shape(scene.ripple[1], "M-67 0 L-12 -5 L31 -4 L5 -2 L22 -1 M-28 5 H11 L-2 6 M40 1 L70 3 L52 4");
                ctx.restore();
            }
            // After sunset the whole western sky reflects in a low, wide band.
            if (dusk) {
                ctx.save();
                ctx.translate(lightX, horizon);
                ctx.scale(w * .46, depth * .45);
                glow(0, 0, 1, scene.reflection);
                for (let i = 0; i < w * .52; i++) {
                    const t = random() ** 2;
                    ctx.fillStyle = i % 3 ? "#ffbdcd80" : "#fff2dcb0";
                    ctx.fillRect(random() - random(), t, .005 + random() * .04, .005 + t * .005);
                }
                ctx.restore();
                return;
            }
            if (sunset) sunsetReflection(lightX, horizon, radius, depth);
            else glow(lightX, horizon, radius * 2.5, scene.reflection);
            for (let i = 0; i < radius * 15; i++) {
                const t = random();
                const x = lightX + (random() - random()) * radius * (1.2 + 2.7 * t);
                const y = horizon + t * depth * .77;
                const length = (2 + random() * 14) * (.5 + t);
                ctx.globalAlpha = (1 - t * t) * (.4 + .6 * random()) * (winter ? .38 : 1);
                ctx.fillStyle = i % 4 ? "#fff9d9ad" : "#ffffff";
                ctx.fillRect(x - length / 2, y, length, .5 + t);
                if (i % 37 === 0) ctx.fillRect(x, y - 2, 1, 5);
            }
            ctx.globalAlpha = 1;
        }

        function horizonMist() {
            const { mist } = scene;
            const depth = Math.min(skyHeight * (narrow ? .6 : 1), w * 1.3) * .026;
            const top = horizon - 2 * depth;
            ctx.fillStyle = gradient(top, horizon + depth, [[0, mist + "00"], [.66, mist + "70"], [1, mist + "00"]]);
            ctx.fillRect(0, top, w, 3 * depth);
        }

        function sailboat(x, y, size) {
            const [main, shade, jib, edge] = scene.sails;
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(size / 100, size / 100);
            // A broken reflection, a thin wake, then the hull and two curved sails.
            for (let i = 0; i < 100; i++) {
                const t = random();
                ctx.fillStyle = t < .13 ? "#113c6175" : scene.sailReflection;
                ctx.fillRect((random() - .55) * (66 - 46 * t), t * 43, 2 + random() * 9, .9);
            }
            shape("#ffffffcd", "M-75 0 Q-27 -3 46 -1 L16 1 L-37 2 M-61 4 L-27 2 L-21 4");
            shape("#17415c", "M-34 -10 Q-3 -7 43 -12 L30 -1 Q0 2 -29 -1 Z M-3 -9 L-2 -99 L-1 -9");
            shape("#e57448", "M-33 -8 Q8 -5 42 -11 L39 -8 Q5 -3 -31 -6 M-2 -97 L-18 -94 L-2 -91");
            shape(main, "M-22 -10 L-15 -15 L8 -15 L15 -10 M-4 -93 Q-28 -64 -36 -18 L-4 -18 Z");
            shape(shade, "M-36 -18 Q-29 -51 -4 -93 Q-24 -51 -28 -18 M-4 -93 L-4 -18 L-10 -18");
            shape(jib, "M1 -88 Q11 -54 37 -16 Q19 -24 0 -16 Z");
            shape(edge, "M1 -88 Q11 -54 37 -16 L30 -19 Q11 -49 1 -88");
            shape("#39708c", "M-16 -11 L-13 -14 H-7 V-11 Z M-5 -11 V-14 H5 L9 -11 M-36 -18 L-1 -17 V-18 Z");
            shape("#d1b28272", "M-29 -45 Q-18 -42 -4 -44 Q-18 -41 -29 -45 M-19 -68 Q-10 -66 -4 -67 Q-10 -65 -19 -68");
            if (dusk) {
                glow(3, -13, 16, "#ff9c39ea");
                ctx.fillStyle = "#fff4bb";
                circle(3, -13, 3);
            }
            ctx.restore();
        }

        function beach() {
            // Follow the same sweeping shoreline for the shallows, foam and wet sand.
            const surf = field(24), near = narrow ? .52 : .57;
            function shore(t) {
                return h * (near + (.48 - near) * t * t - .018 * Math.sin(t * 8.3) + .005 * surf(t));
            }
            const swell = field(9);
            for (const [i, offset] of [-.049, -.018, 0, .008, .023].entries()) {
                const foam = field(Math.ceil(w / 22));
                ctx.fillStyle = scene.beach[i];
                ctx.beginPath();
                ctx.moveTo(0, h);
                for (let x = 0; x <= w; x++) {
                    const t = x / w;
                    const edge = Math.min(w, h) * (.005 * foam(t) + random() * .003);
                    ctx.lineTo(x, shore(t) + h * offset * (1 + .38 * swell(t)) + edge);
                }
                ctx.lineTo(w, h);
                ctx.fill();
            }
            ctx.fillStyle = scene.foam;
            for (let i = 0; i < w; i++) {
                const t = random();
                const y = shore(t) - random() ** 2 * h * .034;
                circle(t * w, y, random() ** 2 * 1.5);
                if (i % 3 === 0) {
                    const crest = shore(t) - h * (.049 + .019 * swell(t));
                    ctx.fillRect(t * w, crest + (random() - .5) * 6, 1 + 17 * random(), random() * 1.6);
                }
            }
        }

        // Keep the windswept pines in proportion in portrait views.
        function pine(x, height) {
            const size = Math.min(landHeight, w * 1.15) * height / 100;
            const [, y] = bluff[x - bluff[0][0]];
            ctx.save();
            ctx.translate(x, y + 6);
            ctx.scale(size / w, size / landHeight);
            shape(rock, "M-9 2 Q-2 -24 -16 -39 L-13 -55 L-28 -85 L-9 -58 L-8 -42 Q4 -26 8 1 L19 4 M-9 -43 L13 -73 L6 -54 M-11 -47 L-43 -57 L-52 -66 L-33 -57 L-12 -55");
            for (const [u, v, r] of [[-43, -64, 25], [12, -71, 23], [-25, -85, 34]]) {
                for (let i = 0; i < 35; i++) {
                    const t = random() * 2 - 1;
                    const a = u + t * r, b = v + r * (t * t * .2 + random() * .26);
                    const s = r * (.1 + random() * .18);
                    ctx.fillStyle = rock;
                    circle(a, b, s);
                    ctx.fillStyle = winter ? rim : cliff + "c4";
                    circle(a - s * .3, b - s * .72, s * .72);
                }
            }
            ctx.restore();
        }

        function groundCover(line) {
            for (const [x, y] of line) {
                const growth = scrub((x + 210) / 440);
                const r = 1 + (1 + growth) * random() * (x > 35 ? 7 : 4);
                ctx.fillStyle = winter || growth < 0 ? cliff : rock + "75";
                circle(x, y + r * .4, r);
                ctx.fillStyle = winter ? rim : rim + "68";
                circle(x - r * .4, y - r * .5, winter ? r * .9 + 1 : r * .45);
            }
        }

        function reef(x, y, size) {
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(size, size);
            shape(rock, "M-35 0 L-26 -4 L-18 -13 L-6 -15 L-3 -18 L9 -17 L15 -11 L22 -9 L26 -3 L34 0");
            shape(facet, "M-31 -1 L-18 -13 L6 -16 L-9 -10 L-13 -3 L-17 -8 M8 -14 L14 -11 L15 -5");
            if (winter) shape(rim, "M-25 -5 L-18 -15 L-8 -16 L-4 -19 L9 -18 L17 -10 L2 -12 L-9 -9 L-16 -10");
            shape(scene.foam, "M-53 0 L-5 -2 L47 0 L14 2 M-26 4 L6 3 L21 5");
            ctx.restore();
        }

        function headland() {
            ctx.save();
            ctx.scale(w / 1000, landHeight / 1000);
            shape(gradient(75, 153, [[0, rock + "ac"], [1, rock + "00"]]),
                "M-210 76 L-90 63 L230 86 V158 L110 130 L142 126 L48 124 L76 117 L-48 109 L-12 106 L-132 89 L-88 84 Z");
            polygon(gradient(-8, 58, [[0, cliff], [1, rock]]), [...bluff, [230, 92], [-91, 78]]);
            groundCover(bluff);
            pine(119, 68);
            pine(85, 38);
            pine(184, 47);
            // A narrow path bends down from the lighthouse door.
            shape(rim + "9c", "M-2 0 H2 Q-5 7 -31 9 Q-62 11 -48 16 Q-29 26 -76 37 L-109 46 Q-31 22 -57 18 Q-81 10 -32 7 Q-7 6 -2 0");

            // Split the cliff face into slanting strata, clipped to the rough waterline.
            ctx.save();
            polygon(gradient(-25, 86, [[0, facet], [1, rock]]), [...ledge, ...foot.slice().reverse()]);
            ctx.clip();
            for (let i = 0; i < ledge.length; i += 4) {
                const [x, y] = ledge[i];
                const depth = foot[i][1] - y;
                const tilt = cracks(i / ledge.length);
                ctx.save();
                ctx.translate(x, y + depth * (.29 - tilt * .47));
                ctx.scale(1 + tilt * .7, .67 + depth / 180);
                shape(rock + "bd", "M-12 8 L-6 -4 L5 -9 L22 -8 L14 11 L6 15 L2 27 L-24 41 L-12 22 Z");
                shape(facet + "73", "M-22 37 L-11 17 L-6 -4 L6 -9 L1 0 L-6 5 L-9 19 Z M-3 25 L5 12 L12 10 Z");
                ctx.restore();
            }
            ctx.restore();
            groundCover(ledge);

            reef(-246, 81, .76);
            reef(-218, 82, .29);
            reef(-154, 95, .7);
            reef(60, 103, .69);
            reef(97, 108, 1.2);
            reef(168, 119, .86);
            for (const [x, y] of foot) {
                ctx.fillStyle = random() < .4 ? scene.foam : rock + "77";
                ctx.fillRect(x - 5, y + random() ** 2 * 16, 3 + random() * 12, .5 + random());
            }
            ctx.restore();
        }

        function lighthouse() {
            const size = Math.min(skyHeight * .214, w * .30);
            ctx.save();
            ctx.translate(w * (1 - inset), horizon - skyHeight * .035);
            headland();

            ctx.scale(size / 100, size / 100);
            const tower = scene.tower;
            shape(tower.wall, "M-28 0 V-16 H-12 V0 M-14 0 L-9 -75 L9 -75 L14 0 Z");
            shape(tower.stripe, "M-10 -60 Q0 -58 10 -60 L11 -46 Q0 -44 -11 -46 Z M-12 -29 Q0 -27 12 -29 L13 -15 Q0 -13 -13 -15 Z M-31 -15 L-21 -23 H-12 V-15");
            shape(tower.shade, "M-2 -75 H10 L15 0 H-3 Z M-21 0 V-22 L-12 -15 V0");
            shape(tower.edge, "M5 -75 H10 L15 0 H8 Z");
            shape("#101e39", "M-14 -78 H14 L10 -72 H-10 Z M-9 -78 V-92 H9 V-78 Z M-4 0 V-10 Q0 -14 4 -10 V0");
            shape("#b9463b", "M-12 -92 L0 -101 L12 -92 Z");
            shape("#632f3f", "M0 -101 L12 -92 H4 Z");
            ctx.fillStyle = tower.glass;
            ctx.fillRect(-7, -90, 14, 10);
            ctx.fillStyle = tower.windows;
            ctx.fillRect(-26, -11, 3, 5);
            ctx.fillRect(-19, -11, 3, 5);
            ctx.fillRect(-1, -41, 3, 5);
            ctx.fillRect(-1, -69, 3, 5);
            ctx.fillStyle = "#0b1930";
            ctx.fillRect(-.6, -106, 1.2, 7);
            ctx.fillRect(-14, -83, 28, 1);
            for (let i = -14; i <= 14; i += 4) ctx.fillRect(i, -83, .8, 6);
            shape(rock + "ad", "M-30 -1 H15 L29 1 H4 V0 H-4 V1 H-31");
            if (winter) {
                shape(rim, "M-13 -92 L0 -103 L12 -92 L0 -98 L-8 -92 Z M-15 -79 H15 V-77 H-15 M-32 -15 L-22 -25 H-12 V-21 H-20 L-28 -15 M-33 1 Q-26 -4 -15 -2 L-4 1 M6 1 Q13 -3 22 1");
            }
            if (night) {
                const beam = ctx.createLinearGradient(-160, 0, 0, 0);
                beam.addColorStop(0, "#ffe9b000");
                beam.addColorStop(1, "#ffdf94c9");
                ctx.filter = `blur(${size * dy * .018}px)`;
                shape(beam, "M0 -83 L-160 -87 L-160 -117 L0 -88");
                ctx.filter = "none";
            }
            if (!day) {
                glow(0, -85, sunset ? 17 : 31, "#ffaf42aa");
                glow(0, -85, 12, "#fff396");
            }
            ctx.fillStyle = day ? "#548297" : "#fffad9";
            circle(0, -85, 3.6);
            ctx.restore();
        }

        sky();
        sea();
        horizonMist();
        beach();
        lighthouse();
        if (dusk) {
            sailboat(w * (inset + .08), horizon + skyHeight * .012, Math.min(skyHeight * .048, w * .07));
        } else if (sunset) {
            sailboat(lightX - radius * .56, horizon + skyHeight * .025, Math.min(skyHeight * .098, w * .13));
        } else if (day) {
            sailboat(w * inset, horizon + skyHeight * (narrow ? .02 : .042), Math.min(skyHeight * .182, w * .23));
            sailboat(w * (inset + .17), horizon + skyHeight * .009, Math.min(skyHeight * .04, w * .07));
        }
        if (winter) snowfall(h * .51);
        ctx.fillStyle = gradient(h * .46, h * (narrow ? .57 : .635), [[0, page + "00"], [1, page]]);
        ctx.fillRect(0, h * .46, w, h);
    }

    return { scenes, draw, skyLimit: { desktop: .405, mobile: .375 } };
}
