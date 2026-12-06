/**
 * Fitting one map's coordinates onto another's: shared by the scripts that line maps up
 * (import-nyt-places.mjs, build-national-counties.mjs).
 *
 * A model is { fit(pairs), apply(fit, point) }, where pairs are [[x, y], [u, v]]: a point in the
 * source map and where it should land in the target map.
 */

/** The rings of an SVG path made of absolute M and L commands. */
export function pathRings(path) {
    return path
        .split(/M/)
        .filter(Boolean)
        .map((ring) => {
            const numbers = ring.match(/-?\d+(?:\.\d+)?/g).map(Number);
            const points = [];
            for (let i = 0; i + 1 < numbers.length; i += 2)
                points.push([numbers[i], numbers[i + 1]]);
            return points;
        });
}

export function bounds(pointLists) {
    let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const points of pointLists) {
        for (const [x, y] of points) {
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
        }
    }
    return [minX, minY, maxX, maxY];
}

/** Area centroid of the largest ring. */
export function centroid(ringList) {
    let best = null;
    let bestArea = 0;
    for (const points of ringList) {
        let area = 0;
        let x = 0;
        let y = 0;
        points.forEach(([x0, y0], i) => {
            const [x1, y1] = points[(i + 1) % points.length];
            const cross = x0 * y1 - x1 * y0;
            area += cross;
            x += (x0 + x1) * cross;
            y += (y0 + y1) * cross;
        });
        if (Math.abs(area) > bestArea) {
            bestArea = Math.abs(area);
            best = [x / (3 * area), y / (3 * area)];
        }
    }
    return best;
}

/**
 * u = a·x + b·y + c, v = b·x − a·y + d (a scale and rotation, with the y axis flipped), by least
 * squares.
 */
export const flippedSimilarity = {
    fit(pairs) {
        const n = pairs.length;
        const mean = (f) => pairs.reduce((sum, p) => sum + f(p), 0) / n;
        const mx = mean(([[x]]) => x);
        const my = mean(([[, y]]) => y);
        const mu = mean(([, [u]]) => u);
        const mv = mean(([, [, v]]) => v);
        let ta = 0;
        let tb = 0;
        let bottom = 0;
        for (const [[x, y], [u, v]] of pairs) {
            const [dx, dy, du, dv] = [x - mx, y - my, u - mu, v - mv];
            ta += dx * du - dy * dv;
            tb += dy * du + dx * dv;
            bottom += dx * dx + dy * dy;
        }
        const a = ta / bottom;
        const b = tb / bottom;
        return { a, b, c: mu - a * mx - b * my, d: mv - b * mx + a * my };
    },
    apply: ({ a, b, c, d }, [x, y]) => [a * x + b * y + c, b * x - a * y + d],
};

/** Solves the square system m·x = r by Gaussian elimination with partial pivoting. */
function solve(m, r) {
    const n = r.length;
    const a = m.map((row, i) => [...row, r[i]]);
    for (let col = 0; col < n; col++) {
        let pivot = col;
        for (let row = col + 1; row < n; row++)
            if (Math.abs(a[row][col]) > Math.abs(a[pivot][col])) pivot = row;
        [a[col], a[pivot]] = [a[pivot], a[col]];
        for (let row = col + 1; row < n; row++) {
            const f = a[row][col] / a[col][col];
            for (let k = col; k <= n; k++) a[row][k] -= f * a[col][k];
        }
    }
    const x = new Array(n).fill(0);
    for (let row = n - 1; row >= 0; row--) {
        let sum = a[row][n];
        for (let k = row + 1; k < n; k++) sum -= a[row][k] * x[k];
        x[row] = sum / a[row][row];
    }
    return x;
}

/**
 * u and v each a polynomial in x and y of the given degree (1: affine, 2: quadratic), by least
 * squares. Coordinates are centred and scaled first, so the system stays well conditioned.
 */
export function polynomial(degree) {
    const basis = (x, y) => {
        const terms = [1, x, y];
        if (degree >= 2) terms.push(x * x, x * y, y * y);
        if (degree >= 3) terms.push(x * x * x, x * x * y, x * y * y, y * y * y);
        return terms;
    };
    return {
        fit(pairs) {
            const n = pairs.length;
            const mx = pairs.reduce((s, [[x]]) => s + x, 0) / n;
            const my = pairs.reduce((s, [[, y]]) => s + y, 0) / n;
            const k =
                Math.max(
                    ...pairs.map(([[x, y]]) =>
                        Math.max(Math.abs(x - mx), Math.abs(y - my)),
                    ),
                ) || 1;
            const size = basis(0, 0).length;
            const m = Array.from({ length: size }, () =>
                new Array(size).fill(0),
            );
            const ru = new Array(size).fill(0);
            const rv = new Array(size).fill(0);
            for (const [[x, y], [u, v]] of pairs) {
                const b = basis((x - mx) / k, (y - my) / k);
                for (let i = 0; i < size; i++) {
                    ru[i] += b[i] * u;
                    rv[i] += b[i] * v;
                    for (let j = 0; j < size; j++) m[i][j] += b[i] * b[j];
                }
            }
            return { mx, my, k, cu: solve(m, ru), cv: solve(m, rv) };
        },
        apply({ mx, my, k, cu, cv }, [x, y]) {
            const b = basis((x - mx) / k, (y - my) / k);
            let u = 0;
            let v = 0;
            for (let i = 0; i < b.length; i++) {
                u += cu[i] * b[i];
                v += cv[i] * b[i];
            }
            return [u, v];
        },
    };
}

export const miss = (model, fit, [from, to]) => {
    const [u, v] = model.apply(fit, from);
    return Math.hypot(u - to[0], v - to[1]);
};

/** Fits the pairs, then refits without those far off the fit. */
export function robustFit(model, pairs, { floor = 0.5, rounds = 4 } = {}) {
    let kept = pairs;
    let fit = model.fit(kept);
    for (let round = 0; round < rounds; round++) {
        const misses = kept
            .map((p) => miss(model, fit, p))
            .sort((x, y) => x - y);
        const limit = Math.max(
            floor,
            3 * misses[Math.floor(misses.length / 2)],
        );
        const next = kept.filter((p) => miss(model, fit, p) <= limit);
        if (next.length === kept.length || next.length < 3) break;
        kept = next;
        fit = model.fit(kept);
    }
    const misses = kept.map((p) => miss(model, fit, p));
    return {
        fit,
        kept,
        used: kept.length,
        of: pairs.length,
        meanMiss: misses.reduce((x, y) => x + y, 0) / misses.length,
    };
}

/** The points on the outside edge of a map: ends of edges that only one area has. */
export function outerPoints(ringList) {
    const edges = new Map();
    for (const points of ringList) {
        points.forEach((point, i) => {
            const next = points[(i + 1) % points.length];
            const a = point.join();
            const b = next.join();
            if (a === b) return;
            const key = a < b ? `${a} ${b}` : `${b} ${a}`;
            const edge = edges.get(key);
            if (edge) edge.count++;
            else edges.set(key, { count: 1, ends: [point, next] });
        });
    }
    const points = new Map();
    for (const { count, ends } of edges.values())
        if (count === 1) for (const end of ends) points.set(end.join(), end);
    return [...points.values()];
}

/** Adds points along each ring so no two neighbours are more than `step` apart. */
export function densify(ringList, step) {
    return ringList.map((points) => {
        const out = [];
        points.forEach((p, i) => {
            const q = points[(i + 1) % points.length];
            const parts = Math.max(
                1,
                Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / step),
            );
            for (let t = 0; t < parts; t++)
                out.push([
                    p[0] + ((q[0] - p[0]) * t) / parts,
                    p[1] + ((q[1] - p[1]) * t) / parts,
                ]);
        });
        return out;
    });
}

/** Finds the nearest of the points within about a cell of a place. */
export function nearestFinder(points, cell = 8) {
    const grid = new Map();
    for (const point of points) {
        const key = `${Math.floor(point[0] / cell)} ${Math.floor(point[1] / cell)}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(point);
    }
    return ([x, y]) => {
        const cx = Math.floor(x / cell);
        const cy = Math.floor(y / cell);
        let best = null;
        let bestDistance = Infinity;
        for (let i = -1; i <= 1; i++) {
            for (let j = -1; j <= 1; j++) {
                for (const point of grid.get(`${cx + i} ${cy + j}`) ?? []) {
                    const distance = Math.hypot(point[0] - x, point[1] - y);
                    if (distance < bestDistance) {
                        bestDistance = distance;
                        best = point;
                    }
                }
            }
        }
        return best;
    };
}

/**
 * Improves a fit by matching one map's outline to the other's, over and over (iterative closest
 * point), leaving out the stretches that differ (often coastline drawn differently). `anchors`
 * are extra fixed pairs (such as matched county centres) fitted alongside, each counted `weight`
 * times.
 */
export function refineByOutline(
    model,
    fit,
    sourceOutline,
    targetOutline,
    { cell = 8, floor = 0.5, anchors = [], weight = 1, maxPoints = 4000 } = {},
) {
    const nearest = nearestFinder(targetOutline, cell);
    const step = Math.max(1, Math.floor(sourceOutline.length / maxPoints));
    const source = sourceOutline.filter((_, i) => i % step === 0);
    const ends = [
        source[0],
        source.at(-1),
        source[Math.floor(source.length / 2)],
    ];
    let pairs = [];
    for (let round = 0; round < 40; round++) {
        pairs = [];
        for (const point of source) {
            const match = nearest(model.apply(fit, point));
            if (match) pairs.push([point, match]);
        }
        if (pairs.length < 10) break;
        const misses = pairs
            .map((p) => miss(model, fit, p))
            .sort((x, y) => x - y);
        const limit = Math.max(
            floor,
            2 * misses[Math.floor(misses.length / 2)],
        );
        pairs = pairs.filter((p) => miss(model, fit, p) <= limit);
        const weighted = [...pairs];
        for (let i = 0; i < weight; i++) weighted.push(...anchors);
        const next = model.fit(weighted);
        const moved = Math.max(
            ...ends.map((p) => {
                const [a, b] = [model.apply(next, p), model.apply(fit, p)];
                return Math.hypot(a[0] - b[0], a[1] - b[1]);
            }),
        );
        fit = next;
        if (moved < 0.001 * cell) break;
    }
    const misses = pairs.map((p) => miss(model, fit, p));
    return {
        fit,
        share: pairs.length / source.length,
        meanMiss: misses.reduce((x, y) => x + y, 0) / (misses.length || 1),
    };
}
