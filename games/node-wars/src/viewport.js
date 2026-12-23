(() => {
    "use strict";

    function create(board, layer) {
        const svg = board.node();
        const bounds = svg.viewBox.baseVal;
        let transform = d3.zoomIdentity;
        let maxScale = 6;
        const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
        const center = () => [bounds.width / 2, bounds.height / 2];
        const local = point => transform.invert(point);

        // Anchor a world point at a position in the SVG viewport, within map bounds.
        function place([x, y], [px, py], scale = transform.k) {
            const k = clamp(scale, 1, maxScale);
            const tx = clamp(px - x * k, bounds.width * (1 - k), 0);
            const ty = clamp(py - y * k, bounds.height * (1 - k), 0);
            transform = d3.zoomIdentity.translate(tx, ty).scale(k);
            layer.attr("transform", transform);
            board.classed("zoomed", k > 1);
            d3.select("#zoomIn").attr("aria-disabled", k === maxScale);
            d3.select("#zoomOut").attr("aria-disabled", k === 1);
        }

        function visible(point, margin = 0) {
            const [x, y] = transform.apply(point);
            return x >= margin && x <= bounds.width - margin && y >= margin && y <= bounds.height - margin;
        }

        function zoom(factor, pivot) {
            const at = pivot ?? center();
            place(local(at), at, factor * transform.k);
        }

        function resize(height, limit) {
            const [x, y] = local(center());
            const relativeY = y / bounds.height;
            maxScale = limit;
            board.attr("viewBox", `0 0 900 ${height}`);
            place([x, relativeY * height], center());
        }

        return {
            local, place, zoom, resize, visible,
            scale: () => transform.k,
            reset: () => place([0, 0], [0, 0], 1),
            zoomAt(factor, point) {
                if (factor > 1 && transform.k === maxScale) return;
                if (factor > 1 && visible(point)) place(point, center(), transform.k * factor);
                else zoom(factor);
            },
            reveal(point, radius) {
                if (!visible(point, radius * transform.k)) place(point, center());
            }
        };
    }
    NodeWars.viewport = { create };
})();
