function setupStartLandscape(mobile) {
    "use strict";

    const landscapes = [createMountainLandscape(), createCoastLandscape(), createCityLandscape()];
    const landscapeFor = theme => landscapes.find(item => item.scenes[theme]);
    const canvas = document.getElementById("landscape");
    const search = document.getElementById("search");
    const root = document.documentElement;
    const meta = document.querySelector('meta[name="theme-color"]');
    let lastSearchTop;

    function setTheme(theme) {
        if (theme === root.dataset.theme) return;
        root.dataset.theme = theme;
        draw();
    }

    function draw() {
        const w = canvas.clientWidth, h = canvas.clientHeight;
        if (!w || !h) return;
        const scale = Math.min(devicePixelRatio, 2, 2400 / w);
        canvas.width = Math.round(w * scale);
        canvas.height = Math.round(h * scale);
        lastSearchTop = search.offsetTop;
        paint(canvas, root.dataset.theme, w, h, mobile.matches, lastSearchTop);
    }

    function drawPreview(target, theme) {
        if (target.dataset.theme === theme) return;
        target.dataset.theme = theme;
        // Crop a 3:2 desktop composition to the preview canvas.
        paint(target, theme, target.width, target.width * 2 / 3, false);
    }

    function paint(target, theme, w, h, narrow, searchTop = h) {
        const ctx = target.getContext("2d", { alpha: false });
        if (!ctx) return;
        const dy = target === canvas ? target.height / h : 1;
        ctx.scale(target.width / w, dy);
        const style = getComputedStyle(target);
        const top = style.getPropertyValue("--sky").trim();
        const page = style.getPropertyValue("--page").trim();
        if (target === canvas) meta.content = top;
        const landscape = landscapeFor(theme);
        const scene = landscape?.scenes[theme];
        // Keep boats above the search bar without scaling the foreground.
        const limit = landscape?.skyLimit;
        const skyHeight = limit ? Math.min(h, searchTop / (narrow ? limit.mobile : limit.desktop)) : h;
        const skyStops = scene ? scene.sky : [[.63, page]];
        ctx.fillStyle = gradient(0, skyHeight, [[0, top], ...skyStops, [1, page]]);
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

        function shape(color, path) {
            ctx.fillStyle = color;
            ctx.fill(new Path2D(path));
        }

        function glow(x, y, r, color) {
            const fill = ctx.createRadialGradient(x, y, 0, x, y, r);
            fill.addColorStop(0, color);
            fill.addColorStop(1, color.slice(0, 7) + "00");
            ctx.fillStyle = fill;
            circle(x, y, r);
        }

        function stars(x, y, r, clearTitle = false) {
            // Sparse starbursts among the smaller stars, with clear space around the moon.
            for (let i = 0; i < w * h / 5100; i++) {
                const a = random() * w, b = random() * skyHeight * .32;
                if (Math.hypot(x - a, y - b) < r * 1.4) continue;
                if (clearTitle && b > h * .18 && Math.abs(a - w / 2) < Math.min(156, w * .28)) continue;
                ctx.fillStyle = i % 3 ? "#d1eaff85" : "#fff5dbca";
                circle(a, b, .4 + random() * .9);
                if (i % 17 === 0) {
                    ctx.fillRect(a - 3, b - .4, 6, .8);
                    ctx.fillRect(a - .4, b - 3, .8, 6);
                }
            }
        }

        function twilight(x, y, clouds) {
            // The western sky stays warm after the sun has dipped below the horizon.
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(w * .57, skyHeight * .21);
            glow(0, 0, 1, "#ffe4aad9");
            ctx.restore();

            // Long, pink-edged clouds frame the open sky above the title.
            for (const [left, top, span] of clouds) {
                ctx.save();
                ctx.translate(w * left, skyHeight * top);
                ctx.scale(w * span / 100, Math.min(w * Math.abs(span), skyHeight * .53) / 125);
                if (Math.abs(span) > .2) {
                    shape(gradient(-10, 6, [[0, "#9958bb26"], [.6, "#ed74ada6"], [1, "#ffc2bbce"]]),
                        "M-42 -3 L-15 -5 Q-4 -11 12 -6 L5 -9 Q22 -8 32 -2 Q45 -4 52 1 Q63 0 72 4 L96 6 Q59 6 19 1 Z");
                }
                shape("#ffd0c8ce", "M-36 -3 L38 2 L23 2 L64 6 Q19 3 -36 -3 M50 4 L102 6 L78 6 M-12 3 L32 6 L9 6");
                shape("#fff1d5b0", "M-6 0 L32 3 L9 2 M21 7 L63 8 L43 8 M68 5 L96 6 L80 6");
                ctx.restore();
            }
        }

        function reflectStrip(sourceY, targetY, shift) {
            // Sample in canvas pixels and draw in scaled scene coordinates.
            ctx.drawImage(target, 0, Math.round(sourceY * dy), target.width, Math.ceil(dy),
                shift - 4, targetY, w + 8, 1.1);
        }

        function sunsetReflection(x, y, radius, depth) {
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(radius * 2.4, depth);
            const light = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
            light.addColorStop(0, "#ffdc43");
            light.addColorStop(.42, "#ffab24a6");
            light.addColorStop(1, "#ff932000");
            ctx.fillStyle = light;
            ctx.fillRect(-1, 0, 2, 1);
            ctx.restore();
        }

        function winterSun(x, y, r) {
            glow(x, y, r * 4.4, "#fff5ddae");
            ctx.fillStyle = gradient(y - r, y + r, [[0, "#fffefa"], [.6, "#fffaf1e0"], [1, "#fff5e9a3"]]);
            circle(x, y, r);
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(r, r);
            shape("#e2e9f26b", "M-3 .52 L.6 .16 L2.6 .25 L-.8 .38 M-1.8 .83 L.9 .59 L3 .68 L-1.5 .94");
            ctx.restore();
        }

        function snowfall(bottom) {
            ctx.fillStyle = "#ffffffce";
            for (let i = 0; i < w * h / 3200; i++) circle(random() * w, random() * bottom, .4 + random() * 1.6);
        }

        const water = Math.round(h * style.getPropertyValue("--water-ratio"));
        landscape.draw({ ctx, w, h, skyHeight, searchTop, narrow, dy, page, water, theme, scene },
            { random, field, gradient, circle, shape, glow, stars, twilight, reflectStrip, sunsetReflection, winterSun, snowfall });
    }

    const resize = new ResizeObserver(entries => {
        if (entries.some(entry => entry.target === canvas) ||
            (landscapeFor(root.dataset.theme)?.skyLimit && search.offsetTop !== lastSearchTop)) draw();
    });
    resize.observe(canvas);
    resize.observe(search, { box: "border-box" });
    return { setTheme, drawPreview };
}
