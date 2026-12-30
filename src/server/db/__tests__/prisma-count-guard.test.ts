// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const PG_IDENTIFIER_MAX_BYTES = 63;
const PRISMA_AGGR_COUNT_PREFIX = "_aggr_count_";
const MAX_COUNT_RELATION_BYTES =
  PG_IDENTIFIER_MAX_BYTES - Buffer.byteLength(PRISMA_AGGR_COUNT_PREFIX, "utf8"); // 51

interface CountSelectViolation {
  filePath: string;
  line: number;
  relationName: string;
  relationBytes: number;
  aliasBytes: number;
}

function getPropertyNameText(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text;
  }
  return null;
}

function findUnsafeCountSelectKeys(sourceText: string, filePath: string): CountSelectViolation[] {
  const scriptKind = filePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true, scriptKind);
  const violations: CountSelectViolation[] = [];

  function visit(node: ts.Node): void {
    if (
      ts.isPropertyAssignment(node) &&
      getPropertyNameText(node.name) === "_count" &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      for (const prop of node.initializer.properties) {
        if (
          ts.isPropertyAssignment(prop) &&
          getPropertyNameText(prop.name) === "select" &&
          ts.isObjectLiteralExpression(prop.initializer)
        ) {
          for (const selectProp of prop.initializer.properties) {
            if (ts.isSpreadAssignment(selectProp)) continue;
            const relationName = getPropertyNameText(selectProp.name);
            if (!relationName) continue;
            const relationBytes = Buffer.byteLength(relationName, "utf8");
            if (relationBytes > MAX_COUNT_RELATION_BYTES) {
              const { line } = sourceFile.getLineAndCharacterOfPosition(selectProp.name.getStart());
              violations.push({
                filePath,
                line: line + 1,
                relationName,
                relationBytes,
                aliasBytes: Buffer.byteLength(PRISMA_AGGR_COUNT_PREFIX, "utf8") + relationBytes,
              });
            }
          }
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return violations;
}

function collectSourceFiles(dir: string, results: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const fullPath = path.join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      const normalized = fullPath.replaceAll("\\", "/");
      if (normalized.endsWith("/src/server/db/generated")) continue;
      collectSourceFiles(fullPath, results);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry)) continue;
    if (/\.(test|spec)\.(ts|tsx)$/.test(entry)) continue;
    results.push(fullPath);
  }
  return results;
}

describe("Prisma 7 _count.select PostgreSQL identifier limit guard", () => {
  it("flags relation names over 51 bytes and ignores shorter keys and nested where filters", () => {
    const ok51 = "a".repeat(MAX_COUNT_RELATION_BYTES);
    const tooLong52 = "b".repeat(MAX_COUNT_RELATION_BYTES + 1);
    const compositeFkRelation =
      "training_program_versions_training_program_versions_organization_id_program_idTotraining_programs";
    const sample = `
      prisma.training_programs.findMany({
        include: {
          _count: {
            select: {
              ${ok51}: { where: { ${"c".repeat(70)}: true } },
              ${tooLong52}: true,
              ${compositeFkRelation}: true,
            },
          },
        },
      });
    `;

    const violations = findUnsafeCountSelectKeys(sample, "sample.ts");
    expect(violations).toHaveLength(2);
    expect(violations[0]?.relationName).toBe(tooLong52);
    expect(violations[0]?.relationBytes).toBe(52);
    expect(violations[0]?.aliasBytes).toBe(64);
    expect(violations[1]?.relationName).toBe(compositeFkRelation);
  });

  it("finds no _count.select relation keys exceeding 51 UTF-8 bytes in src/", () => {
    const srcDir = path.resolve(import.meta.dirname, "../../..");
    const files = collectSourceFiles(srcDir);
    const allViolations: CountSelectViolation[] = [];

    for (const filePath of files) {
      const sourceText = readFileSync(filePath, "utf8");
      if (!sourceText.includes("_count")) continue;
      const relativePath = path.relative(process.cwd(), filePath).replaceAll("\\", "/");
      allViolations.push(...findUnsafeCountSelectKeys(sourceText, relativePath));
    }

    const message = allViolations
      .map(
        (v) =>
          `${v.filePath}:${v.line}: "${v.relationName}" (${v.relationBytes} bytes; alias "${PRISMA_AGGR_COUNT_PREFIX}..." is ${v.aliasBytes} > ${PG_IDENTIFIER_MAX_BYTES}). Use a batched groupBy query instead.`,
      )
      .join("\n");

    expect(allViolations, message).toEqual([]);
  });
});
