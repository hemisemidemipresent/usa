import { describe, expect, it } from "vitest";
import { DEFAULT_MAP_OPTIONS, mapQuery, parseMapQuery } from "./routes.ts";

describe("mapQuery", () => {
    it("is empty for the defaults", () => {
        for (const office of [
            "house",
            "senate",
            "governor",
            "president",
        ] as const) {
            expect(mapQuery(office, DEFAULT_MAP_OPTIONS)).toBe("");
        }
    });

    it("names the House map and district shapes", () => {
        expect(
            mapQuery("house", {
                ...DEFAULT_MAP_OPTIONS,
                view: "state",
                districtShapes: "geo",
            }),
        ).toBe("?map=states&districts=geo");
        expect(
            mapQuery("house", {
                ...DEFAULT_MAP_OPTIONS,
                districtShapes: "geo",
            }),
        ).toBe("?districts=geo");
    });

    it("names the Senate, governor and presidential county maps", () => {
        for (const office of ["senate", "governor", "president"] as const) {
            expect(
                mapQuery(office, {
                    ...DEFAULT_MAP_OPTIONS,
                    mapShapes: "county",
                }),
            ).toBe("?map=counties");
        }
    });

    it("leaves out other offices' options", () => {
        const options = {
            view: "state",
            districtShapes: "geo",
            mapShapes: "county",
        } as const;
        expect(mapQuery("house", options)).toBe("?map=states&districts=geo");
        expect(mapQuery("senate", options)).toBe("?map=counties");
    });
});

describe("parseMapQuery", () => {
    it("reads what mapQuery writes", () => {
        const options = {
            view: "state",
            districtShapes: "geo",
            mapShapes: "county",
        } as const;
        expect(parseMapQuery("house", mapQuery("house", options))).toEqual({
            view: "state",
            districtShapes: "geo",
        });
        expect(
            parseMapQuery("president", mapQuery("president", options)),
        ).toEqual({ mapShapes: "county" });
    });

    it("fills in the defaults for missing or unknown values", () => {
        expect(parseMapQuery("house", "?map=nonsense")).toEqual({
            view: "district",
            districtShapes: "hex",
        });
        expect(parseMapQuery("president", "")).toEqual({
            mapShapes: "state",
        });
        expect(parseMapQuery("senate", "?map=counties")).toEqual({
            mapShapes: "county",
        });
        expect(parseMapQuery("governor", "?districts=geo")).toEqual({
            mapShapes: "state",
        });
    });

    it("ignores case", () => {
        expect(parseMapQuery("house", "?MAP=States&districts=GEO")).toEqual({
            view: "district",
            districtShapes: "geo",
        });
        expect(parseMapQuery("house", "?map=States")).toMatchObject({
            view: "state",
        });
    });
});
