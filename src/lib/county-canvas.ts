/**
 * Draws the national county map's ~3,150 areas on a canvas under the map's SVG, which keeps only
 * the borders, roads and labels. Thousands of SVG paths (or 2D canvas paths) take a tenth of a
 * second or more to paint, so panning, zooming and recolouring lagged. Here the areas are
 * triangulated once and drawn with WebGL in one call: their colours live in a small texture, so a
 * new year only uploads new colours, and easing between years is done by the GPU. Browsers without
 * WebGL get a 2D canvas instead.
 *
 * The canvas follows the SVG's viewBox (which MapZoom rewrites as the map zooms) and finds the area
 * under the pointer. Browser only.
 */
import earcut from "earcut";

export type Rgb = [number, number, number];
type Ring = [number, number][];

/** One area to draw: its key (unique on the map), SVG path and rings. */
export interface CanvasArea {
    key: string;
    path: string;
    rings: Ring[];
}

/** How long colours take to change, in ms (none with reduced motion). */
const EASE_TIME = 450;
/** Size of the grid cells the hit test looks areas up by, in map units. */
const CELL = 12;
/** How much darker the area under the pointer is drawn. */
const HOVER_DARKEN = 0.86;

const easeInOut = (t: number) =>
    t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;

/** The first three numbers in a colour such as rgb(1, 2, 3). */
function numbersOf(color: string): Rgb {
    const numbers = color.match(/-?\d+(?:\.\d+)?/g);
    return numbers && numbers.length >= 3
        ? [Number(numbers[0]), Number(numbers[1]), Number(numbers[2])]
        : [128, 128, 128];
}

const rgbString = (r: number, g: number, b: number, factor = 1) =>
    `rgb(${Math.round(r * factor)},${Math.round(g * factor)},${Math.round(b * factor)})`;

function ringBox(rings: Ring[]): [number, number, number, number] {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const ring of rings) {
        for (const [x, y] of ring) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
        }
    }
    return [x0, y0, x1, y1];
}

function contains(ring: Ring, [x, y]: [number, number]): boolean {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i]!;
        const [xj, yj] = ring[j]!;
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
            inside = !inside;
        }
    }
    return inside;
}

const ringArea = (ring: Ring) => {
    let area = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        area += (ring[j]![0] - ring[i]![0]) * (ring[j]![1] + ring[i]![1]);
    }
    return Math.abs(area / 2);
};

/**
 * An area's triangles, as flat x, y coordinates three points at a time. Rings inside an odd
 * number of others are holes, cut from the smallest ring around them.
 */
export function triangulate(rings: Ring[]): number[] {
    const open = rings
        .map((ring) =>
            ring.length > 1 &&
            ring[0]![0] === ring.at(-1)![0] &&
            ring[0]![1] === ring.at(-1)![1]
                ? ring.slice(0, -1)
                : ring,
        )
        .filter((ring) => ring.length >= 3);
    const depth = open.map((ring, i) =>
        open.reduce(
            (count, other, j) =>
                j !== i && contains(other, ring[0]!) ? count + 1 : count,
            0,
        ),
    );
    const holes = new Map<number, Ring[]>();
    open.forEach((ring, i) => {
        if (depth[i]! % 2 === 0) return;
        let parent = -1;
        open.forEach((other, j) => {
            if (depth[j] !== depth[i]! - 1 || !contains(other, ring[0]!))
                return;
            if (parent < 0 || ringArea(other) < ringArea(open[parent]!)) {
                parent = j;
            }
        });
        if (parent >= 0) {
            if (!holes.has(parent)) holes.set(parent, []);
            holes.get(parent)!.push(ring);
        }
    });
    const triangles: number[] = [];
    open.forEach((outer, i) => {
        if (depth[i]! % 2 === 1) return;
        const parts = [outer, ...(holes.get(i) ?? [])];
        const flat: number[] = [];
        const holeStarts: number[] = [];
        for (const [k, ring] of parts.entries()) {
            if (k > 0) holeStarts.push(flat.length / 2);
            for (const [x, y] of ring) flat.push(x, y);
        }
        for (const index of earcut(flat, holeStarts)) {
            triangles.push(flat[index * 2]!, flat[index * 2 + 1]!);
        }
    });
    return triangles;
}

/** Roads over the areas: SVG paths of lines (M x,y L x,y …), the main ones and the rest. */
export interface RoadLines {
    major: string;
    minor: string;
}

/** How the roads are drawn: black, at this opacity and width (CSS pixels) in both themes. */
const ROAD_STYLE = {
    major: { opacity: 0.25, width: 1 },
    minor: { opacity: 0.14, width: 0.7 },
} as const;

/** The lines of an SVG path of lines, as flat x, y lists. */
function pathLines(path: string): number[][] {
    return path
        .split("M")
        .filter(Boolean)
        .map((line) => (line.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number));
}

/** Map units to device pixels: (a·x + c·y + e, b·x + d·y + f). */
type Transform = [number, number, number, number, number, number];

interface Frame {
    transform: Transform;
    width: number;
    height: number;
    /** How far from the old colours to the new ones, 0 to 1. */
    mix: number;
    hovered: number;
    borders: boolean;
    /** The panel's colour, for the 2D canvas's county borders. */
    panel: Rgb;
    /** The part of the map on screen, in map units. */
    view: [number, number, number, number];
    /** Device pixels per CSS pixel. */
    ratio: number;
    /** Which roads to draw. */
    roads: { major: boolean; minor: boolean };
}

interface Renderer {
    setGeometry(areas: CanvasArea[]): void;
    setColors(from: Float32Array, to: Float32Array): void;
    setRoads(roads: RoadLines | null): void;
    draw(frame: Frame): void;
}

const VERTEX_SHADER = `
attribute vec2 a_position;
attribute float a_area;
uniform vec3 u_row0;
uniform vec3 u_row1;
uniform vec2 u_size;
uniform float u_columns;
uniform float u_hovered;
varying vec2 v_texel;
varying float v_hovered;
void main() {
    vec3 point = vec3(a_position, 1.0);
    vec2 pixel = vec2(dot(u_row0, point), dot(u_row1, point));
    gl_Position = vec4(pixel.x / u_size.x * 2.0 - 1.0, 1.0 - pixel.y / u_size.y * 2.0, 0.0, 1.0);
    float row = floor((a_area + 0.5) / u_columns);
    float column = a_area - row * u_columns;
    v_texel = (vec2(column, row) + 0.5) / u_columns;
    v_hovered = abs(a_area - u_hovered) < 0.5 ? 1.0 : 0.0;
}`;

const FRAGMENT_SHADER = `
precision mediump float;
uniform sampler2D u_from;
uniform sampler2D u_to;
uniform float u_mix;
varying vec2 v_texel;
varying float v_hovered;
void main() {
    vec3 color = mix(texture2D(u_from, v_texel).rgb, texture2D(u_to, v_texel).rgb, u_mix);
    if (v_hovered > 0.5) color *= ${HOVER_DARKEN.toFixed(2)};
    gl_FragColor = vec4(color, 1.0);
}`;

/**
 * A road segment as a quad: its two ends in map units and which corner this is (along, 0 or 1;
 * side, -1 or 1), widened in screen pixels so lines keep their width at every zoom. Square ends
 * half a width long close the joins between segments.
 */
const LINE_VERTEX_SHADER = `
attribute vec2 a_from;
attribute vec2 a_to;
attribute vec2 a_corner;
uniform vec3 u_row0;
uniform vec3 u_row1;
uniform vec2 u_size;
uniform float u_width;
void main() {
    vec2 p0 = vec2(dot(u_row0, vec3(a_from, 1.0)), dot(u_row1, vec3(a_from, 1.0)));
    vec2 p1 = vec2(dot(u_row0, vec3(a_to, 1.0)), dot(u_row1, vec3(a_to, 1.0)));
    vec2 along = p1 - p0;
    float len = length(along);
    vec2 dir = len > 0.0001 ? along / len : vec2(1.0, 0.0);
    vec2 normal = vec2(-dir.y, dir.x);
    float halfWidth = u_width * 0.5;
    vec2 pixel = mix(p0, p1, a_corner.x) + normal * a_corner.y * halfWidth
        + dir * (a_corner.x * 2.0 - 1.0) * halfWidth;
    gl_Position = vec4(pixel.x / u_size.x * 2.0 - 1.0, 1.0 - pixel.y / u_size.y * 2.0, 0.0, 1.0);
}`;

const LINE_FRAGMENT_SHADER = `
precision mediump float;
uniform float u_opacity;
void main() {
    gl_FragColor = vec4(0.0, 0.0, 0.0, u_opacity);
}`;

/** The corners of a segment's two triangles: (along, side). */
const QUAD = [0, -1, 1, -1, 1, 1, 0, -1, 1, 1, 0, 1];

/** Every segment of the lines as six vertices of (from, to, corner). */
function lineVertices(path: string): Float32Array {
    const lines = pathLines(path);
    const segments = lines.reduce(
        (sum, line) => sum + Math.max(0, line.length / 2 - 1),
        0,
    );
    const data = new Float32Array(segments * 36);
    let at = 0;
    for (const line of lines) {
        for (let i = 0; i + 3 < line.length; i += 2) {
            for (let k = 0; k < 12; k += 2) {
                data[at++] = line[i]!;
                data[at++] = line[i + 1]!;
                data[at++] = line[i + 2]!;
                data[at++] = line[i + 3]!;
                data[at++] = QUAD[k]!;
                data[at++] = QUAD[k + 1]!;
            }
        }
    }
    return data;
}

function compileProgram(
    gl: WebGLRenderingContext,
    vertex: string,
    fragment: string,
): WebGLProgram {
    const shader = (type: number, source: string) => {
        const s = gl.createShader(type)!;
        gl.shaderSource(s, source);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
            throw new Error(gl.getShaderInfoLog(s) ?? "shader");
        }
        return s;
    };
    const program = gl.createProgram()!;
    gl.attachShader(program, shader(gl.VERTEX_SHADER, vertex));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(program) ?? "program");
    }
    return program;
}

class WebGlRenderer implements Renderer {
    #gl: WebGLRenderingContext;
    #program: WebGLProgram;
    #positions: WebGLBuffer;
    #areaIndexes: WebGLBuffer;
    #textures: [WebGLTexture, WebGLTexture];
    #vertices = 0;
    #columns = 1;
    #uniforms: Record<string, WebGLUniformLocation | null> = {};
    #attributes: { position: number; area: number };

    static create(canvas: HTMLCanvasElement): WebGlRenderer | null {
        const gl = canvas.getContext("webgl", {
            antialias: true,
            // Each road layer darkens a pixel once, however many segments overlap there.
            stencil: true,
            // So a crossfade can copy the canvas (see leaveFadingSnapshot).
            preserveDrawingBuffer: true,
            premultipliedAlpha: true,
        });
        if (!gl) return null;
        try {
            return new WebGlRenderer(gl);
        } catch {
            return null;
        }
    }

    constructor(gl: WebGLRenderingContext) {
        this.#gl = gl;
        const shader = (type: number, source: string) => {
            const s = gl.createShader(type)!;
            gl.shaderSource(s, source);
            gl.compileShader(s);
            if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
                throw new Error(gl.getShaderInfoLog(s) ?? "shader");
            }
            return s;
        };
        const program = gl.createProgram()!;
        gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX_SHADER));
        gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            throw new Error(gl.getProgramInfoLog(program) ?? "program");
        }
        this.#program = program;
        for (const name of [
            "u_row0",
            "u_row1",
            "u_size",
            "u_columns",
            "u_hovered",
            "u_from",
            "u_to",
            "u_mix",
        ]) {
            this.#uniforms[name] = gl.getUniformLocation(program, name);
        }
        this.#attributes = {
            position: gl.getAttribLocation(program, "a_position"),
            area: gl.getAttribLocation(program, "a_area"),
        };
        this.#positions = gl.createBuffer()!;
        this.#areaIndexes = gl.createBuffer()!;
        const texture = () => {
            const t = gl.createTexture()!;
            gl.bindTexture(gl.TEXTURE_2D, t);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
            gl.texParameteri(
                gl.TEXTURE_2D,
                gl.TEXTURE_WRAP_S,
                gl.CLAMP_TO_EDGE,
            );
            gl.texParameteri(
                gl.TEXTURE_2D,
                gl.TEXTURE_WRAP_T,
                gl.CLAMP_TO_EDGE,
            );
            return t;
        };
        this.#textures = [texture(), texture()];
        this.#lineProgram = compileProgram(
            gl,
            LINE_VERTEX_SHADER,
            LINE_FRAGMENT_SHADER,
        );
        for (const name of [
            "u_row0",
            "u_row1",
            "u_size",
            "u_width",
            "u_opacity",
        ]) {
            this.#lineUniforms[name] = gl.getUniformLocation(
                this.#lineProgram,
                name,
            );
        }
        this.#lineAttributes = {
            from: gl.getAttribLocation(this.#lineProgram, "a_from"),
            to: gl.getAttribLocation(this.#lineProgram, "a_to"),
            corner: gl.getAttribLocation(this.#lineProgram, "a_corner"),
        };
    }

    #lineProgram: WebGLProgram;
    #lineUniforms: Record<string, WebGLUniformLocation | null> = {};
    #lineAttributes: { from: number; to: number; corner: number };
    #roads: Record<
        "major" | "minor",
        { buffer: WebGLBuffer; vertices: number }
    > | null = null;

    setRoads(roads: RoadLines | null): void {
        const gl = this.#gl;
        if (this.#roads) {
            gl.deleteBuffer(this.#roads.major.buffer);
            gl.deleteBuffer(this.#roads.minor.buffer);
            this.#roads = null;
        }
        if (!roads) return;
        const layer = (path: string) => {
            const data = lineVertices(path);
            const buffer = gl.createBuffer()!;
            gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
            gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
            return { buffer, vertices: data.length / 6 };
        };
        this.#roads = { major: layer(roads.major), minor: layer(roads.minor) };
    }

    #drawRoads(frame: Frame): void {
        const roads = this.#roads;
        if (!roads) return;
        const gl = this.#gl;
        const u = this.#lineUniforms;
        const at = this.#lineAttributes;
        gl.useProgram(this.#lineProgram);
        const [a, b, c, d, e, f] = frame.transform;
        gl.uniform3f(u.u_row0!, a, c, e);
        gl.uniform3f(u.u_row1!, b, d, f);
        gl.uniform2f(u.u_size!, frame.width, frame.height);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(gl.EQUAL, 0, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
        for (const kind of ["minor", "major"] as const) {
            if (!frame.roads[kind] || !roads[kind].vertices) continue;
            // Lines thinner than a device pixel are drawn a pixel wide and fainter.
            const width = ROAD_STYLE[kind].width * frame.ratio;
            gl.uniform1f(u.u_width!, Math.max(1, width));
            gl.uniform1f(
                u.u_opacity!,
                ROAD_STYLE[kind].opacity * Math.min(1, width),
            );
            gl.clear(gl.STENCIL_BUFFER_BIT);
            gl.bindBuffer(gl.ARRAY_BUFFER, roads[kind].buffer);
            gl.enableVertexAttribArray(at.from);
            gl.vertexAttribPointer(at.from, 2, gl.FLOAT, false, 24, 0);
            gl.enableVertexAttribArray(at.to);
            gl.vertexAttribPointer(at.to, 2, gl.FLOAT, false, 24, 8);
            gl.enableVertexAttribArray(at.corner);
            gl.vertexAttribPointer(at.corner, 2, gl.FLOAT, false, 24, 16);
            gl.drawArrays(gl.TRIANGLES, 0, roads[kind].vertices);
        }
        gl.disableVertexAttribArray(at.from);
        gl.disableVertexAttribArray(at.to);
        gl.disableVertexAttribArray(at.corner);
        gl.disable(gl.STENCIL_TEST);
        gl.disable(gl.BLEND);
    }

    setGeometry(areas: CanvasArea[]): void {
        const gl = this.#gl;
        const parts = areas.map((area) => triangulate(area.rings));
        const count = parts.reduce((sum, part) => sum + part.length / 2, 0);
        const positions = new Float32Array(count * 2);
        const indexes = new Float32Array(count);
        let at = 0;
        parts.forEach((part, i) => {
            positions.set(part, at * 2);
            indexes.fill(i, at, at + part.length / 2);
            at += part.length / 2;
        });
        gl.bindBuffer(gl.ARRAY_BUFFER, this.#positions);
        gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.#areaIndexes);
        gl.bufferData(gl.ARRAY_BUFFER, indexes, gl.STATIC_DRAW);
        this.#vertices = count;
        this.#columns = Math.max(1, Math.ceil(Math.sqrt(areas.length)));
    }

    setColors(from: Float32Array, to: Float32Array): void {
        const gl = this.#gl;
        const size = this.#columns;
        const upload = (texture: WebGLTexture, colors: Float32Array) => {
            const bytes = new Uint8Array(size * size * 4);
            for (let i = 0; i < colors.length / 3; i++) {
                bytes[i * 4] = colors[i * 3]!;
                bytes[i * 4 + 1] = colors[i * 3 + 1]!;
                bytes[i * 4 + 2] = colors[i * 3 + 2]!;
                bytes[i * 4 + 3] = 255;
            }
            gl.bindTexture(gl.TEXTURE_2D, texture);
            gl.texImage2D(
                gl.TEXTURE_2D,
                0,
                gl.RGBA,
                size,
                size,
                0,
                gl.RGBA,
                gl.UNSIGNED_BYTE,
                bytes,
            );
        };
        upload(this.#textures[0], from);
        upload(this.#textures[1], to);
    }

    draw(frame: Frame): void {
        const gl = this.#gl;
        const u = this.#uniforms;
        gl.viewport(0, 0, frame.width, frame.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (!this.#vertices) return;
        gl.useProgram(this.#program);
        const [a, b, c, d, e, f] = frame.transform;
        gl.uniform3f(u.u_row0!, a, c, e);
        gl.uniform3f(u.u_row1!, b, d, f);
        gl.uniform2f(u.u_size!, frame.width, frame.height);
        gl.uniform1f(u.u_columns!, this.#columns);
        gl.uniform1f(u.u_hovered!, frame.hovered);
        gl.uniform1f(u.u_mix!, frame.mix);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.#textures[0]);
        gl.uniform1i(u.u_from!, 0);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.#textures[1]);
        gl.uniform1i(u.u_to!, 1);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.#positions);
        gl.enableVertexAttribArray(this.#attributes.position);
        gl.vertexAttribPointer(
            this.#attributes.position,
            2,
            gl.FLOAT,
            false,
            0,
            0,
        );
        gl.bindBuffer(gl.ARRAY_BUFFER, this.#areaIndexes);
        gl.enableVertexAttribArray(this.#attributes.area);
        gl.vertexAttribPointer(this.#attributes.area, 1, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLES, 0, this.#vertices);
        gl.disableVertexAttribArray(this.#attributes.position);
        gl.disableVertexAttribArray(this.#attributes.area);
        this.#drawRoads(frame);
    }
}

/** The fallback: each area a 2D canvas path, outlined in its own colour to close the gaps. */
class CanvasRenderer implements Renderer {
    #context: CanvasRenderingContext2D;
    #paths: Path2D[] = [];
    #boxes: [number, number, number, number][] = [];
    #from: Float32Array = new Float32Array();
    #to: Float32Array = new Float32Array();

    #roads: { major: Path2D; minor: Path2D } | null = null;

    constructor(canvas: HTMLCanvasElement) {
        this.#context = canvas.getContext("2d")!;
    }

    setRoads(roads: RoadLines | null): void {
        this.#roads = roads
            ? { major: new Path2D(roads.major), minor: new Path2D(roads.minor) }
            : null;
    }

    setGeometry(areas: CanvasArea[]): void {
        this.#paths = areas.map((area) => new Path2D(area.path));
        this.#boxes = areas.map((area) => ringBox(area.rings));
    }

    setColors(from: Float32Array, to: Float32Array): void {
        this.#from = from;
        this.#to = to;
    }

    draw(frame: Frame): void {
        const context = this.#context;
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, frame.width, frame.height);
        context.setTransform(...frame.transform);
        const [left, top, right, bottom] = frame.view;
        const panel = frame.borders ? rgbString(...frame.panel) : null;
        context.lineWidth = (frame.borders ? 0.6 : 0.5) / frame.transform[0];
        context.lineJoin = "round";
        const order = this.#paths.map((_, i) => i);
        // The area under the pointer last, so its outline is not drawn over.
        if (frame.hovered >= 0) order.push(order.splice(frame.hovered, 1)[0]!);
        for (const i of order) {
            const [x0, y0, x1, y1] = this.#boxes[i]!;
            if (x1 < left || x0 > right || y1 < top || y0 > bottom) continue;
            const k = frame.mix;
            const channel = (c: number) =>
                this.#from[i * 3 + c]! +
                (this.#to[i * 3 + c]! - this.#from[i * 3 + c]!) * k;
            const color = rgbString(
                channel(0),
                channel(1),
                channel(2),
                i === frame.hovered ? HOVER_DARKEN : 1,
            );
            context.fillStyle = color;
            context.strokeStyle = panel ?? color;
            context.fill(this.#paths[i]!, "evenodd");
            context.stroke(this.#paths[i]!);
        }
        if (this.#roads) {
            context.strokeStyle = "#000";
            for (const kind of ["minor", "major"] as const) {
                if (!frame.roads[kind]) continue;
                context.globalAlpha = ROAD_STYLE[kind].opacity;
                context.lineWidth =
                    (ROAD_STYLE[kind].width * frame.ratio) / frame.transform[0];
                context.stroke(this.#roads[kind]);
            }
            context.globalAlpha = 1;
        }
    }
}

export class CountyCanvas {
    #canvas: HTMLCanvasElement;
    #svg: SVGSVGElement;
    #renderer: Renderer;
    #hitContext: CanvasRenderingContext2D;
    /** Resolves CSS colours (var(), light-dark()) to RGB through its computed style. */
    #probe: HTMLElement;
    #colors = new Map<string, Rgb>();
    /** Whether light-dark() picks its dark colour now, or null until worked out. */
    #dark: boolean | null = null;
    #keys: string[] = [];
    #indexOf = new Map<string, number>();
    #hitPaths: Path2D[] = [];
    #boxes: [number, number, number, number][] = [];
    #grid = new Map<string, number[]>();
    #from: Float32Array = new Float32Array();
    #to: Float32Array = new Float32Array();
    #hovered = -1;
    #borders = false;
    #hasRoads = false;
    #minorRoads = false;
    #frame = 0;
    #easeStart = 0;
    #easing = false;
    #observers: { disconnect(): void }[] = [];
    /** Called when the theme changes: the caller sets its colours again, resolved anew. */
    onTheme: (() => void) | null = null;

    constructor(
        canvas: HTMLCanvasElement,
        svg: SVGSVGElement,
        probe: HTMLElement,
    ) {
        this.#canvas = canvas;
        this.#svg = svg;
        this.#probe = probe;
        this.#renderer =
            WebGlRenderer.create(canvas) ?? new CanvasRenderer(canvas);
        this.#hitContext = document.createElement("canvas").getContext("2d")!;
        const viewBox = new MutationObserver(() => this.draw());
        viewBox.observe(svg, {
            attributes: true,
            attributeFilter: ["viewBox"],
        });
        const size = new ResizeObserver(() => this.draw());
        size.observe(svg);
        const theme = new MutationObserver(() => {
            this.#colors.clear();
            this.#dark = null;
            this.onTheme?.();
        });
        theme.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["data-theme"],
        });
        this.#observers = [viewBox, size, theme];
    }

    destroy(): void {
        cancelAnimationFrame(this.#frame);
        for (const observer of this.#observers) observer.disconnect();
    }

    /** A CSS colour as RGB, in the current theme. */
    resolve(color: string): Rgb {
        let rgb = this.#colors.get(color);
        if (rgb) return rgb;
        // The margin scale's light-dark(rgb(…), rgb(…)) is read here, without a style lookup each.
        const pair = color.startsWith("light-dark(")
            ? color.match(/rgb\([^)]*\)/g)
            : null;
        if (pair?.length === 2) {
            this.#dark ??=
                this.#computed(
                    "light-dark(rgb(0, 0, 0), rgb(255, 255, 255))",
                )[0] > 127;
            rgb = numbersOf(pair[this.#dark ? 1 : 0]!);
        } else {
            rgb = this.#computed(color);
        }
        this.#colors.set(color, rgb);
        return rgb;
    }

    /** A CSS colour as RGB, through the probe's computed style. */
    #computed(color: string): Rgb {
        this.#probe.style.color = color;
        return numbersOf(getComputedStyle(this.#probe).color);
    }

    /** The areas to draw; the colours of areas kept carry over. */
    setAreas(areas: CanvasArea[]): void {
        const oldIndex = this.#indexOf;
        const oldFrom = this.#from;
        const oldTo = this.#to;
        const mix = this.#mixNow();
        this.#keys = areas.map((area) => area.key);
        this.#indexOf = new Map(this.#keys.map((key, i) => [key, i]));
        this.#hitPaths = areas.map((area) => new Path2D(area.path));
        this.#boxes = areas.map((area) => ringBox(area.rings));
        this.#grid.clear();
        this.#boxes.forEach(([x0, y0, x1, y1], index) => {
            for (
                let i = Math.floor(x0 / CELL);
                i <= Math.floor(x1 / CELL);
                i++
            ) {
                for (
                    let j = Math.floor(y0 / CELL);
                    j <= Math.floor(y1 / CELL);
                    j++
                ) {
                    const cell = `${i} ${j}`;
                    let list = this.#grid.get(cell);
                    if (!list) this.#grid.set(cell, (list = []));
                    list.push(index);
                }
            }
        });
        // Areas start from their colour so far, or from "no data".
        const noData = this.resolve("var(--no-data)");
        const colors = new Float32Array(areas.length * 3);
        this.#keys.forEach((key, i) => {
            const old = oldIndex.get(key);
            for (let c = 0; c < 3; c++) {
                colors[i * 3 + c] =
                    old === undefined
                        ? noData[c]!
                        : oldFrom[old * 3 + c]! +
                          (oldTo[old * 3 + c]! - oldFrom[old * 3 + c]!) * mix;
            }
        });
        this.#from = colors;
        this.#to = colors.slice();
        this.#easing = false;
        this.#hovered = -1;
        this.#renderer.setGeometry(areas);
        this.#renderer.setColors(this.#from, this.#to);
        this.draw();
    }

    /** New colours by area key, eased to from the current ones (or set at once). */
    setColors(colors: Map<string, string>, animate = true): void {
        const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
        const ease = animate && !reduce;
        const mix = this.#mixNow();
        const from = new Float32Array(this.#keys.length * 3);
        const to = new Float32Array(this.#keys.length * 3);
        this.#keys.forEach((key, i) => {
            const target = this.resolve(colors.get(key) ?? "var(--no-data)");
            for (let c = 0; c < 3; c++) {
                const now =
                    this.#from[i * 3 + c]! +
                    (this.#to[i * 3 + c]! - this.#from[i * 3 + c]!) * mix;
                from[i * 3 + c] = ease ? now : target[c]!;
                to[i * 3 + c] = target[c]!;
            }
        });
        this.#from = from;
        this.#to = to;
        this.#renderer.setColors(from, to);
        this.#easing = ease;
        this.#easeStart = performance.now();
        this.draw();
    }

    /** How far the colours have eased, 0 to 1. */
    #mixNow(now = performance.now()): number {
        if (!this.#easing) return 1;
        return easeInOut(Math.min(1, (now - this.#easeStart) / EASE_TIME));
    }

    /** The roads over the areas, or none. */
    setRoads(roads: RoadLines | null): void {
        this.#renderer.setRoads(roads);
        this.#hasRoads = roads !== null;
        this.draw();
    }

    /** Whether the smaller roads show too. */
    set minorRoads(on: boolean) {
        if (on === this.#minorRoads) return;
        this.#minorRoads = on;
        this.draw();
    }

    set borders(on: boolean) {
        if (on === this.#borders) return;
        this.#borders = on;
        this.draw();
    }

    set hovered(key: string | null) {
        const index = key === null ? -1 : (this.#indexOf.get(key) ?? -1);
        if (index === this.#hovered) return;
        this.#hovered = index;
        this.draw();
    }

    /** The key of the area at a point on the page, if any. */
    areaAt(clientX: number, clientY: number): string | null {
        const matrix = this.#svg.getScreenCTM();
        if (!matrix) return null;
        const { x, y } = new DOMPoint(clientX, clientY).matrixTransform(
            matrix.inverse(),
        );
        const cell = this.#grid.get(
            `${Math.floor(x / CELL)} ${Math.floor(y / CELL)}`,
        );
        if (!cell) return null;
        for (let k = cell.length - 1; k >= 0; k--) {
            const i = cell[k]!;
            const [x0, y0, x1, y1] = this.#boxes[i]!;
            if (x < x0 || x > x1 || y < y0 || y > y1) continue;
            if (
                this.#hitContext.isPointInPath(
                    this.#hitPaths[i]!,
                    x,
                    y,
                    "evenodd",
                )
            ) {
                return this.#keys[i]!;
            }
        }
        return null;
    }

    /** Draws on the next frame. */
    draw(): void {
        if (this.#frame) return;
        this.#frame = requestAnimationFrame((now) => {
            this.#frame = 0;
            this.#paint(now);
        });
    }

    #paint(now: number): void {
        const mix = this.#mixNow(now);
        if (mix >= 1) this.#easing = false;
        const canvas = this.#canvas;
        const rect = canvas.getBoundingClientRect();
        const matrix = this.#svg.getScreenCTM();
        if (!matrix || rect.width === 0) return;
        const ratio = window.devicePixelRatio || 1;
        const width = Math.round(rect.width * ratio);
        const height = Math.round(rect.height * ratio);
        if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
        }
        const left = (rect.left - matrix.e) / matrix.a;
        const top = (rect.top - matrix.f) / matrix.d;
        this.#renderer.draw({
            transform: [
                ratio * matrix.a,
                ratio * matrix.b,
                ratio * matrix.c,
                ratio * matrix.d,
                ratio * (matrix.e - rect.left),
                ratio * (matrix.f - rect.top),
            ],
            width,
            height,
            mix,
            hovered: this.#hovered,
            borders: this.#borders,
            panel: this.#borders ? this.resolve("var(--panel)") : [0, 0, 0],
            ratio,
            roads: {
                major: this.#hasRoads,
                minor: this.#hasRoads && this.#minorRoads,
            },
            view: [
                left,
                top,
                left + rect.width / matrix.a,
                top + rect.height / matrix.d,
            ],
        });
        if (this.#easing) this.draw();
    }
}
