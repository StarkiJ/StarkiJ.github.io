(() => {
    "use strict";

    // Each row is a ridge from left to right, measured relative to the canvas height.
    const ridges = [
        [.226, .214, .291, .252, .321, .34, .378, .314, .304, .213, .272, .18, .151],
        [.176, .27, .25, .345, .318, .401, .364, .369, .29, .328, .306, .224, .252],
        [.241, .302, .35, .33, .426, .414, .453, .418, .39, .349, .388, .28, .301],
        [.28, .37, .362, .421, .424, .489, .485, .43, .421, .409, .327, .351, .258],
        [.365, .386, .439, .445, .523, .578, .528, .49, .462, .397, .404, .342, .38],
        [.342, .431, .48, .501, .615, .619, .575, .598, .54, .464, .443, .402, .33]
    ];
    const colors = ["#c4d5ca", "#a1c0b5", "#71a094", "#417e73", "#235b54", "#0e403b"];
    const canvas = document.getElementById("landscape");
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    // Reset the seed on resize so that the same viewport keeps the same silhouette.
    let seed;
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
        const paint = ctx.createLinearGradient(0, start, 0, end);
        for (const [at, color] of stops) paint.addColorStop(at, color);
        return paint;
    }

    function sky(w, h, narrow) {
        ctx.fillStyle = gradient(0, h, [[0, "#dae9e4"], [.27, "#f6f2e4"], [.51, "#f7f7e9"], [1, "#faf9f2"]]);
        ctx.fillRect(0, 0, w, h);
        const x = w * (narrow ? .8 : .726);
        const y = h * (narrow ? .145 : .19);
        const r = Math.min(w * .046, h * .07);
        ctx.fillStyle = gradient(y - r, y + r, [[0, "#ef9366"], [1, "#f4c798"]]);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.shadowColor = "#ffe5bf";
        ctx.shadowBlur = r;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.fillStyle = "#fff5df6d";
        for (let i = 0; i < 35; i++) {
            ctx.fillRect(x + r * (random() * 3 - 2), y + r * (.3 + .65 * random()), r * 2 * random(), .8);
        }
        ctx.save();
        ctx.translate(w * (narrow ? .16 : .258), h * (narrow ? .14 : .2));
        const scale = Math.min(w / 775, 1.5);
        ctx.scale(scale, scale);
        ctx.strokeStyle = "#42675f";
        ctx.lineCap = "round";
        for (const [a, b, s] of [[0, 0, 1], [32, -14, .67], [50, 0, .5], [-22, 18, .53], [6, 11, .44]]) {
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
    }

    function mountain(w, h, water, narrow, points, layer) {
        const broad = field(22 + layer * 5), fine = field(93), grit = field(311);
        const heights = [];
        ctx.fillStyle = colors[layer];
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

        const size = [0, 0, 5, 10, 19, 35][layer] * Math.min(w / 800, 1.6);
        if (size) {
            for (let x = 0; x < w; x += 1 + random() * size * .17) {
                const y = heights[Math.floor(x)];
                if (y < water - 3) pine(x, y, size * (.2 + random() * .78));
            }
        }
        if (layer === ridges.length - 1) {
            for (let i = 0; i < 15; i++) {
                const edge = 3 + random() * w * .074;
                const x = i % 2 ? edge : w - edge;
                const y = heights[Math.floor(x)];
                pine(x, y + 6, (water - y) * (.35 + random() * .9));
            }
        } else {
            const depth = h * (.25 - layer * .023);
            ctx.fillStyle = gradient(water - depth, water, [[0, "#f8f9ed00"], [1, "#f8f9e6ca"]]);
            ctx.fillRect(0, water - depth, w, depth);
        }
    }

    function reflection(w, h, water) {
        // Mirror the ridges in thin strips, then blend the lake into the page.
        const depth = h * .18;
        const dy = canvas.height / h;
        for (let i = 0; i < depth; i++) {
            const shift = (random() - .5) * (i * .2 + 2);
            ctx.drawImage(canvas, 0, Math.round((water - i * .9 - 2) * dy), canvas.width, Math.ceil(dy),
                shift - 4, water + i, w + 8, 1.1);
        }
        ctx.fillStyle = gradient(water, water + depth, [
            [0, "#d7e5da80"], [.32, "#e1eee5c9"], [.86, "#faf9f2"], [1, "#faf9f2"]
        ]);
        ctx.fillRect(0, water, w, h - water);
        ctx.fillStyle = "#fffcf193";
        for (let i = 0; i < w * .46; i++) {
            ctx.fillRect(random() * w, water + random() * depth * .8, 3 + 23 * random(), .4 + random() * .8);
        }
    }

    function draw() {
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (!w || !h) return;
        const narrow = matchMedia("(max-width: 620px)").matches;
        const scale = Math.min(devicePixelRatio, 2, 2400 / w);
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        ctx.scale(canvas.width / w, canvas.height / h);
        const water = Math.round(h * (narrow ? .44 : .47));
        seed = 137941;
        sky(w, h, narrow);
        ridges.forEach((points, layer) => mountain(w, h, water, narrow, points, layer));
        reflection(w, h, water);
    }

    new ResizeObserver(draw).observe(canvas);
})();
