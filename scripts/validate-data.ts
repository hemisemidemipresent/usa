/**
 * Checks every generated JSON file against the types in src/lib/types.ts.
 *
 * The types are read with the TypeScript compiler, so types.ts is the only description of the
 * data: there is no second schema to keep in step. Each file is walked value by value against its
 * declared type: objects must have exactly the declared properties (or match an index signature),
 * unions must match one member, literals must match exactly.
 *
 * Run with `npm run validate` (part of `npm run build`). Exits with code 1 on the first bad file.
 */
import ts from "typescript";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const typesPath = join(projectRoot, "src", "lib", "types.ts");
const maxErrorsPerFile = 20;

/** Which type each generated file must match, by path relative to the project root. */
const fileTypes: { pattern: RegExp; typeName: string }[] = [
    { pattern: /^data\/results\/\d{4}\.json$/, typeName: "YearResults" },
    { pattern: /^data\/meta\/states\.json$/, typeName: "StatesMeta" },
    {
        pattern: /^public\/data\/results\/\d{4}\/house\.json$/,
        typeName: "HouseResults",
    },
    {
        pattern: /^public\/data\/results\/\d{4}\/(senate|governor)\.json$/,
        typeName: "StatewideResults",
    },
    {
        pattern: /^public\/data\/results\/\d{4}\/president\.json$/,
        typeName: "PresidentialResults",
    },
    {
        pattern: /^public\/data\/shapes\/hex\d{4}\.json$/,
        typeName: "HexMapShapes",
    },
    {
        pattern: /^public\/data\/shapes\/geo\d{4}\.json$/,
        typeName: "GeoNationalShapes",
    },
    {
        pattern: /^public\/data\/shapes\/geo\d{4}\/[A-Z]{2}\.json$/,
        typeName: "GeoStateShapes",
    },
    {
        pattern:
            /^public\/data\/shapes\/counties\/[A-Z]{2}(-[a-z0-9]+)?\.json$/,
        typeName: "CountyShapes",
    },
    {
        pattern: /^public\/data\/shapes\/national-counties\.json$/,
        typeName: "NationalCountyTopology",
    },
    {
        pattern:
            /^public\/data\/shapes\/places\/([A-Z]{2}(-[a-z0-9]+)?|national)\.json$/,
        typeName: "MapPlaces",
    },
    {
        pattern: /^public\/data\/shapes\/regions\/[A-Z]{2}\.json$/,
        typeName: "RegionMap",
    },
    {
        pattern:
            /^public\/data\/counties\/\d{4}\/((senate|governor)-[A-Z]{2}(-special)?|president-[A-Z]{2})\.json$/,
        typeName: "CountyResults",
    },
    {
        pattern: /^public\/data\/counties\/index\.json$/,
        typeName: "CountyResultsIndex",
    },
];

const program = ts.createProgram([typesPath], { strict: true, noEmit: true });
const checker = program.getTypeChecker();
const typesSource = program.getSourceFile(typesPath);
if (!typesSource) throw new Error(`Cannot read ${typesPath}`);
const typesModule = checker.getSymbolAtLocation(typesSource);
if (!typesModule) throw new Error(`${typesPath} has no exports`);
const exportedTypes = new Map(
    checker
        .getExportsOfModule(typesModule)
        .map((symbol) => [
            symbol.name,
            checker.getDeclaredTypeOfSymbol(symbol),
        ]),
);

function describe(value: unknown): string {
    if (value === null) return "null";
    if (Array.isArray(value)) return "array";
    return typeof value === "string"
        ? JSON.stringify(value).slice(0, 40)
        : typeof value;
}

/** Appends to `errors` every way `value` fails to match `type`. */
function check(
    value: unknown,
    type: ts.Type,
    path: string,
    errors: string[],
): void {
    if (errors.length >= maxErrorsPerFile) return;
    const expected = () => checker.typeToString(type);
    const fail = (message?: string) =>
        errors.push(
            `${path || "(root)"}: ${message ?? `expected ${expected()}, got ${describe(value)}`}`,
        );

    if (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) {
        fail("types.ts must not use any or unknown");
        return;
    }
    if (type.isUnion()) {
        const matches = type.types.some((member) => {
            const memberErrors: string[] = [];
            check(value, member, path, memberErrors);
            return memberErrors.length === 0;
        });
        if (matches) return;
        // Report the closest object member's errors rather than a bare mismatch, when there is one.
        const objectMember = type.types.find(
            (member) => member.flags & ts.TypeFlags.Object,
        );
        if (
            objectMember &&
            value !== null &&
            typeof value === "object" &&
            !Array.isArray(value)
        ) {
            check(value, objectMember, path, errors);
        } else fail();
        return;
    }
    if (type.isStringLiteral() || type.isNumberLiteral()) {
        if (value !== type.value) fail();
        return;
    }
    if (type.flags & ts.TypeFlags.BooleanLiteral) {
        if (String(value) !== checker.typeToString(type)) fail();
        return;
    }
    if (type.flags & ts.TypeFlags.String) {
        if (typeof value !== "string") fail();
        return;
    }
    if (type.flags & ts.TypeFlags.Number) {
        if (typeof value !== "number" || !Number.isFinite(value)) fail();
        return;
    }
    if (type.flags & ts.TypeFlags.Boolean) {
        if (typeof value !== "boolean") fail();
        return;
    }
    if (type.flags & ts.TypeFlags.Null) {
        if (value !== null) fail();
        return;
    }
    if (checker.isTupleType(type)) {
        const elementTypes = checker.getTypeArguments(type as ts.TypeReference);
        if (!Array.isArray(value) || value.length !== elementTypes.length) {
            fail();
            return;
        }
        elementTypes.forEach((elementType, i) =>
            check(value[i], elementType, `${path}[${i}]`, errors),
        );
        return;
    }
    if (checker.isArrayType(type)) {
        const [elementType] = checker.getTypeArguments(
            type as ts.TypeReference,
        );
        if (!Array.isArray(value) || !elementType) {
            fail();
            return;
        }
        value.forEach((element, i) =>
            check(element, elementType, `${path}[${i}]`, errors),
        );
        return;
    }
    if (type.flags & ts.TypeFlags.Object) {
        if (
            value === null ||
            typeof value !== "object" ||
            Array.isArray(value)
        ) {
            fail();
            return;
        }
        const record = value as Record<string, unknown>;
        const properties = checker.getPropertiesOfType(type);
        const declared = new Set(properties.map((property) => property.name));
        for (const property of properties) {
            const propertyPath = path
                ? `${path}.${property.name}`
                : property.name;
            const optional = (property.flags & ts.SymbolFlags.Optional) !== 0;
            if (!(property.name in record)) {
                if (!optional) errors.push(`${propertyPath}: missing`);
                continue;
            }
            check(
                record[property.name],
                checker.getTypeOfSymbol(property),
                propertyPath,
                errors,
            );
        }
        const indexInfo = checker
            .getIndexInfosOfType(type)
            .find((info) => info.keyType.flags & ts.TypeFlags.String);
        for (const key of Object.keys(record)) {
            if (declared.has(key)) continue;
            const keyPath = path ? `${path}.${key}` : key;
            if (indexInfo) check(record[key], indexInfo.type, keyPath, errors);
            else errors.push(`${keyPath}: not declared in ${expected()}`);
        }
        return;
    }
    fail(`unsupported type ${expected()} in types.ts`);
}

function jsonFiles(directory: string): string[] {
    if (!existsSync(directory)) return [];
    return readdirSync(directory).flatMap((name) => {
        const fullPath = join(directory, name);
        if (statSync(fullPath).isDirectory()) return jsonFiles(fullPath);
        return name.endsWith(".json") ? [fullPath] : [];
    });
}

const files = [
    ...jsonFiles(join(projectRoot, "data")),
    ...jsonFiles(join(projectRoot, "public", "data")),
];
if (files.length === 0) {
    console.error("No data files found in data/ or public/data/.");
    process.exit(1);
}

let failed = false;
for (const file of files) {
    const relativePath = relative(projectRoot, file).replaceAll("\\", "/");
    const match = fileTypes.find(({ pattern }) => pattern.test(relativePath));
    if (!match) {
        console.error(`✗ ${relativePath}: no type is declared for this file`);
        failed = true;
        continue;
    }
    const type = exportedTypes.get(match.typeName);
    if (!type) throw new Error(`types.ts does not export ${match.typeName}`);
    const errors: string[] = [];
    check(JSON.parse(readFileSync(file, "utf8")), type, "", errors);
    if (errors.length) {
        failed = true;
        console.error(`✗ ${relativePath} (${match.typeName})`);
        for (const error of errors) console.error(`    ${error}`);
    }
}
if (failed) process.exit(1);
console.log(`✓ ${files.length} data files match src/lib/types.ts`);
