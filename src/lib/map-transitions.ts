/**
 * Crossfades for redrawn maps: a snapshot of the old map fades out
 * on top while the new one fades in underneath. Browser only.
 */

/**
 * Leaves a fading copy of the map in `mapElement` over `host` (its positioned panel). By default
 * the copy is the map's first SVG stretched to the element's width, with the element's classes, as
 * its styles (fonts above all) reach a map only inside an element with them; with `whole`, it is everything
 * in the element at the element's own size, so a map laid out beside a key (the pop-ups' region
 * hexmaps) fades out exactly where it was drawn.
 */
export function leaveFadingSnapshot(
    mapElement: HTMLElement | undefined,
    host: HTMLElement | undefined,
    { whole = false }: { whole?: boolean } = {},
): void {
    if (!mapElement || !host || mapElement.hidden) return;
    const snapshot = document.createElement("div");
    snapshot.className = "fading-map" + (whole ? " whole" : "");
    snapshot.setAttribute("aria-hidden", "true");
    snapshot.style.left = `${mapElement.offsetLeft}px`;
    snapshot.style.top = `${mapElement.offsetTop}px`;
    snapshot.style.width = `${mapElement.offsetWidth}px`;
    if (whole) {
        snapshot.style.height = `${mapElement.offsetHeight}px`;
        for (const child of mapElement.children) {
            snapshot.appendChild(child.cloneNode(true));
        }
    } else {
        const svg = mapElement.querySelector("svg");
        if (!svg) return;
        snapshot.classList.add(...mapElement.classList);
        // Left from the map's own arrival, this would replace the fade-out.
        snapshot.classList.remove("map-fade-in");
        // A map drawn partly on a canvas (the county map) keeps a picture of it under the SVG.
        const canvas = mapElement.querySelector("canvas");
        if (canvas && canvas.width > 0) {
            const copy = document.createElement("canvas");
            copy.width = canvas.width;
            copy.height = canvas.height;
            copy.getContext("2d")?.drawImage(canvas, 0, 0);
            copy.style.cssText =
                "position:absolute;inset:0;width:100%;height:100%";
            snapshot.appendChild(copy);
        }
        const svgCopy = svg.cloneNode(true) as SVGSVGElement;
        if (canvas) svgCopy.style.position = "relative";
        snapshot.appendChild(svgCopy);
    }
    host.appendChild(snapshot);
    setTimeout(() => snapshot.remove(), 600);
}

/** Restarts the fade-in animation on a map that was just redrawn. */
export function fadeIn(mapElement: HTMLElement | undefined): void {
    if (!mapElement) return;
    mapElement.classList.remove("map-fade-in");
    void mapElement.offsetWidth;
    mapElement.classList.add("map-fade-in");
}
