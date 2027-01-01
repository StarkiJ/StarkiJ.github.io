function setupStartLandscape() {
    "use strict";

    const scenes = {
        forest: {
            seed: 137941,
            sky: [[.27, "#f6f2e4"], [.51, "#f7f7e9"]],
            sun: ["#ef9366", "#f4c798"], glow: "#ffe5bf", birds: "#42675f",
            peaks: ["#c4d5ca", "#a1c0b5", "#71a094", "#417e73", "#235b54", "#0e403b"],
            fog: ["#f8f9ed00", "#f8f9e6ca"],
            lake: ["#d7e5da80", "#e1eee5c9"], ripple: "#fffcf193"
        },
        autumn: {
            seed: 271828,
            sky: [[.22, "#ffe3b0"], [.46, "#fff1ce"]],
            sun: ["#ff7f3c", "#ffbc55"], glow: "#ffd27a", birds: "#895337",
            leaves: ["#ffca5d", "#fa912c", "#c3451a", "#e8671a"],
            peaks: ["#ebb17e", "#dd8959", "#c96b39", "#ae4625", "#873b27", "#50241e"],
            fog: ["#ffdea300", "#ffe3accc"],
            lake: ["#ffc27866", "#ffe7c2d9"], ripple: "#fff2c4a8"
        },
        snow: {
            seed: 63958,
            sky: [[.21, "#e7f1fc"], [.4, "#ffede0"]],
            sun: ["#fffef9", "#ffe4c9"], glow: "#fff5e3",
            peaks: ["#aac2dc", "#95b2d1", "#7b9dbb", "#5e83a3", "#386080", "#274866"],
            fog: ["#f3faff00", "#edf6ffdf"],
            lake: ["#aacce98c", "#d9eaf9dc"], ripple: "#ffffffa6"
        },
        dusk: {
            seed: 72430,
            sky: [[.14, "#cba3d6"], [.27, "#f8bbca"], [.43, "#ffcfbc"]],
            birds: "#613e67",
            peaks: ["#e799a6", "#ca8099", "#a56391", "#805387", "#58386e", "#352248"],
            fog: ["#ffd0d400", "#ffcfc4cc"],
            lake: ["#db9ebf75", "#f1dcebe0"], ripple: "#fff2dfa8"
        },
        night: {
            seed: 85916,
            sky: [[.26, "#20416b"], [.45, "#75a4b6"]],
            peaks: ["#345d82", "#284d71", "#1b3b61", "#102e4c", "#0a223e", "#07142a"],
            fog: ["#7dbfda00", "#79bfd6a8"],
            lake: ["#2c577a80", "#16324ed4"], ripple: "#99d4ee50"
        }
    };
    // Each row is a ridge from left to right, measured relative to the canvas height.
    const ridges = [
        [.226, .214, .291, .252, .321, .34, .378, .314, .304, .213, .272, .18, .151],
        [.176, .27, .25, .345, .318, .401, .364, .369, .29, .328, .306, .224, .252],
        [.241, .302, .35, .33, .426, .414, .453, .418, .39, .349, .388, .28, .301],
        [.28, .37, .362, .421, .424, .489, .485, .43, .421, .409, .327, .351, .258],
        [.365, .386, .439, .445, .523, .578, .528, .49, .462, .397, .404, .342, .38],
        [.342, .431, .48, .501, .615, .619, .575, .598, .54, .464, .443, .402, .33]
    ];
    const treeSizes = [0, 0, 5, 10, 19, 35];
    const birds = [[0, 0, 1], [32, -14, .67], [50, 0, .5], [-22, 18, .53], [6, 11, .44]];

    const canvas = document.getElementById("landscape");
    const root = document.documentElement;
    const meta = document.querySelector('meta[name="theme-color"]');

    function setTheme(theme) {
        if (theme === root.dataset.theme) return;
        root.dataset.theme = theme;
        draw();
    }

    function draw() {
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (!w || !h) return;
        const narrow = matchMedia("(max-width: 620px)").matches;
        const scale = Math.min(devicePixelRatio, 2, 2400 / w);
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        paint(canvas, root.dataset.theme, w, h, narrow);
    }

    function drawPreview(target, theme) {
        target.dataset.theme = theme;
        // Crop the empty space below the reflection, keeping the desktop composition.
        paint(target, theme, target.width, 240, false);
    }

    function paint(target, theme, w, h, narrow) {
        const ctx = target.getContext("2d", { alpha: false });
        if (!ctx) return;
        const dy = target === canvas ? target.height / h : 1;
        ctx.scale(target.width / w, dy);
        const style = getComputedStyle(target);
        const top = style.getPropertyValue("--sky").trim();
        const page = style.getPropertyValue("--page").trim();
        if (target === canvas) meta.content = top;
        const water = Math.round(h * (narrow ? .44 : .47));
        const scene = scenes[theme];
        const skyStops = scene ? scene.sky : [[.63, page]];
        ctx.fillStyle = gradient(0, h, [[0, top], ...skyStops, [1, page]]);
        ctx.fillRect(0, 0, w, h);
        if (!scene) return;

        let seed = scene.seed;
        function random() {
            seed = seed * 48271 % 2147483647;
            return seed / 2147483647;
        }

        function field(count) {
            const values = Array.from({ length: count + 2 }, () => 2 * random() - 1);
            return t => {
                const i = Math.floor(t * count);
                const p = t * count - i;
                return values[i] + (values[i + 1] - values[i]) * p * p * (3 - 2 * p);
            };
        }

        function gradient(start, end, stops) {
            const fill = ctx.createLinearGradient(0, start, 0, end);
            for (const [at, color] of stops) fill.addColorStop(at, color);
            return fill;
        }

        function circle(x, y, r) {
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
        }

        function moon(x, y, r) {
            // Sparse starbursts among the smaller stars, with clear space around the moon.
            for (let i = 0; i < w * h / 5100; i++) {
                const a = random() * w, b = random() * h * .32;
                if (Math.hypot(x - a, y - b) < r * 1.4) continue;
                ctx.fillStyle = i % 3 ? "#d1eaff85" : "#fff5dbca";
                circle(a, b, .4 + random() * .9);
                if (i % 17 === 0) {
                    ctx.fillRect(a - 3, b - .4, 6, .8);
                    ctx.fillRect(a - .4, b - 3, .8, 6);
                }
            }
            const halo = ctx.createRadialGradient(x, y, 0, x, y, r * 2.8);
            halo.addColorStop(0, "#cbecff5e");
            halo.addColorStop(1, "#91ceff00");
            ctx.fillStyle = halo;
            circle(x, y, r * 2.8);
            ctx.fillStyle = "#fff4cd";
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 1.5);
            ctx.bezierCurveTo(x - r * .35, y - r * .32, x + r * .32, y + r * .35, x + r, y);
            ctx.fill();
        }

        const evening = theme === "autumn" || theme === "dusk";
        const birdScale = Math.min(w / 775, 1.5);
        const inset = narrow ? .16 : .258;
        const flockX = w * (evening ? 1 - inset : inset);
        let flockY = h * (narrow ? .14 : .2);

        function clearRidge(heights, treeSize) {
            // Lift the whole formation only as far as the lowest wing over each peak requires.
            const gap = Math.max(6, h * .028) + treeSize;
            for (const [a, b, s] of birds) {
                const center = flockX + a * birdScale;
                const halfWidth = 10 * s * birdScale + 1;
                const bottom = (b + 2 * s) * birdScale;
                const left = Math.max(0, Math.floor(center - halfWidth));
                const right = Math.min(w, Math.ceil(center + halfWidth));
                for (let x = left; x <= right; x++) flockY = Math.min(flockY, heights[x] - bottom - gap);
            }
        }

        function afterglow(x) {
            // The last light spreads along the western horizon behind the peaks.
            ctx.save();
            ctx.translate(x, h * .28);
            ctx.scale(w * .46, h * .26);
            const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
            glow.addColorStop(0, "#ffe5a9");
            glow.addColorStop(.46, "#ffab83ad");
            glow.addColorStop(1, "#ff91a400");
            ctx.fillStyle = glow;
            ctx.fillRect(-1, -1, 2, 2);
            ctx.restore();

            for (let i = 0; i < 24; i++) {
                const a = random() * w, b = h * (.06 + random() * .16);
                ctx.fillStyle = a < w * .55 ? "#ffe4b97a" : "#ffe5ee44";
                ctx.beginPath();
                ctx.ellipse(a, b, w * (.02 + random() * .12), h * (.001 + random() * .003), -.025, 0, 2 * Math.PI);
                ctx.fill();
            }
        }

        function sky() {
            const x = w * (evening ? (narrow ? .2 : .27) : (narrow ? .8 : .726));
            if (theme === "dusk") return afterglow(x);
            const y = h * (narrow ? .145 : theme === "night" ? .135 : .19);
            const r = Math.min(w * .046, h * .07);
            if (theme === "night") return moon(x, y, r * .82);
            ctx.fillStyle = gradient(y - r, y + r, [[0, scene.sun[0]], [1, scene.sun[1]]]);
            ctx.shadowColor = scene.glow;
            ctx.shadowBlur = r;
            circle(x, y, r);
            ctx.shadowBlur = 0;
            ctx.fillStyle = "#fff5df6d";
            for (let i = 0; i < 35; i++) {
                ctx.fillRect(x + r * (random() * 3 - 2), y + r * (.3 + .65 * random()), r * 2 * random(), .8);
            }
        }

        function drawFlock() {
            ctx.save();
            ctx.translate(flockX, flockY);
            ctx.scale(birdScale, birdScale);
            ctx.strokeStyle = scene.birds;
            ctx.lineCap = "round";
            for (const [a, b, s] of birds) {
                ctx.beginPath();
                ctx.moveTo(a - 8 * s, b - 2 * s);
                ctx.quadraticCurveTo(a - 3 * s, b - 3 * s, a, b + s);
                ctx.quadraticCurveTo(a + 2 * s, b - 4 * s, a + 9 * s, b - 5 * s);
                ctx.lineWidth = s * 1.7;
                ctx.stroke();
            }
            ctx.restore();
        }

        function pine(x, y, height) {
            ctx.beginPath();
            ctx.moveTo(x, y - height);
            const branches = height > 50 ? 26 : 12;
            for (const side of [-1, 1]) {
                for (let i = 0; i < branches; i++) {
                    const n = side < 0 ? i + 1 : branches - i;
                    const t = n / branches;
                    const spread = (.008 + .14 * t) * (n % 2 ? .45 : 1) * (.68 + .54 * random());
                    const drop = n % 2 ? 0 : .8 / branches;
                    ctx.lineTo(x + side * height * spread, y + height * (t + drop - 1) + 1);
                }
            }
            ctx.fill();
            if (theme === "snow" && height > 10) {
                const base = ctx.fillStyle;
                ctx.fillStyle = gradient(y - height, y, [[0, "#ffffffef"], [.58, "#deefffa8"], [1, "#deefff00"]]);
                ctx.fill();
                ctx.fillStyle = base;
            }
        }

        function maple(x, y, size, layer) {
            const radius = size * (.5 + random() * .6);
            const light = scene.leaves[Math.floor(random() * scene.leaves.length)];
            ctx.fillStyle = gradient(y - radius * 1.4, y + radius * .4, [[0, light], [1, scene.peaks[layer]]]);
            ctx.beginPath();
            for (let i = 0; i < 32; i++) {
                const angle = Math.PI * i / 16;
                const r = radius * (.55 + random() * .5);
                ctx.lineTo(x + Math.cos(angle) * r, y - radius * .38 + Math.sin(angle) * r);
            }
            ctx.fill();
        }

        function snowcaps(heights, layer) {
            // Trace the crest, then break the snow line into irregular gullies.
            const ledge = field(36), cracks = field(127);
            ctx.fillStyle = layer ? "#edf6ff" : "#fffaf7";
            ctx.beginPath();
            for (let x = 0; x <= w; x++) ctx.lineTo(x, heights[x]);
            for (let x = w; x >= 0; x--) {
                const drop = Math.max(0, h * (.33 + layer * .04) - heights[x]);
                const depth = drop * (.23 + .16 * ledge(x / w) + .075 * cracks(x / w));
                ctx.lineTo(x, heights[x] + depth);
            }
            ctx.fill();
        }

        function mountain(points, layer) {
            const broad = field(22 + layer * 5), fine = field(93), grit = field(311);
            const heights = [];
            ctx.fillStyle = scene.peaks[layer];
            ctx.beginPath();
            ctx.moveTo(0, water + 2);
            for (let x = 0; x <= w; x++) {
                const t = x / w;
                const index = t * (points.length - 1);
                const i = Math.min(points.length - 2, Math.floor(index));
                const ridge = points[i] + (points[i + 1] - points[i]) * (index - i);
                const texture = .016 * broad(t) + .006 * fine(t) + .003 * grit(t);
                const y = water + h * ((ridge - .5) * (narrow ? .72 : .94) + texture);
                heights.push(Math.min(water + 2, y));
                ctx.lineTo(x, heights[x]);
            }
            ctx.lineTo(w, water + 2);
            ctx.fill();
            if (theme === "snow" && layer < 2) snowcaps(heights, layer);

            const size = treeSizes[layer] * Math.min(w / 800, 1.6);
            if (evening) clearRidge(heights, size);
            if (size) {
                for (let x = 0; x < w; x += scene.leaves ? size * .38 : 1 + random() * size * .17) {
                    const y = heights[Math.floor(x)];
                    if (y >= water - 3) continue;
                    if (scene.leaves) maple(x, y, size * .64, layer);
                    else pine(x, y, size * (.2 + random() * .78));
                }
            }
            if (layer === ridges.length - 1) {
                ctx.fillStyle = scene.peaks[layer];
                for (let i = 0; i < 15; i++) {
                    const edge = 3 + random() * w * .074;
                    const x = i % 2 ? edge : w - edge;
                    const y = heights[Math.floor(x)];
                    pine(x, y + 6, (water - y) * (.35 + random() * .9));
                }
            } else {
                const depth = h * (.25 - layer * .023);
                ctx.fillStyle = gradient(water - depth, water, [[0, scene.fog[0]], [1, scene.fog[1]]]);
                ctx.fillRect(0, water - depth, w, depth);
            }
        }

        function reflection() {
            // Mirror the ridges in thin strips, then blend the lake into the page.
            const depth = h * .18;
            for (let i = 0; i < depth; i++) {
                const shift = (random() - .5) * (i * .2 + 2);
                ctx.drawImage(target, 0, Math.round((water - i * .9 - 2) * dy), target.width, Math.ceil(dy),
                    shift - 4, water + i, w + 8, 1.1);
            }
            ctx.fillStyle = gradient(water, water + depth, [
                [0, scene.lake[0]], [.32, scene.lake[1]], [.86, page], [1, page]
            ]);
            ctx.fillRect(0, water, w, h - water);
            ctx.fillStyle = scene.ripple;
            for (let i = 0; i < w * .46; i++) {
                ctx.fillRect(random() * w, water + random() * depth * .8, 3 + 23 * random(), .4 + random() * .8);
            }
        }

        sky();
        if (scene.birds && !evening) drawFlock();
        ridges.forEach(mountain);
        if (evening) drawFlock();
        if (theme === "snow") {
            ctx.fillStyle = "#ffffffce";
            for (let i = 0; i < w * h / 3200; i++) circle(random() * w, random() * water, .4 + random() * 1.6);
        }
        reflection();
    }

    new ResizeObserver(draw).observe(canvas);
    return { setTheme, drawPreview };
}
