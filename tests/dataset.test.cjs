const { test } = require("node:test");
const assert = require("node:assert/strict");
const { cell, stats } = require("../apps/desktop/dataset.ts");
test("dataset formulas isolate errors, blanks, cycles and visible aggregates", () => {
  const reading = { Name: "读数", Kind: "number", ID: "raw" };
  const result = { Name: "换算", Kind: "formula", Config: "([读数]+2)*3/2" };
  const fields = [reading, result],
    row = { Values: { raw: "2" } },
    blank = { Values: {} };
  const calculate = (Config) => cell(fields, row, { ...result, Config });
  assert.equal(calculate(result.Config), "6");
  assert.equal(cell(fields, blank, result), "");
  assert.equal(calculate("1 / 0"), "#除数为零");
  assert.equal(calculate("foo()"), "#表达式错误");
  assert.equal(calculate("[未知]"), "#未知字段");
  assert.equal(calculate("-".repeat(512) + "2"), "#过于复杂");
  assert.equal(stats([row, blank], fields, result), "计数 1　求和 6　平均 6");
  result.Config = "[换算]";
  assert.equal(cell(fields, row, result), "#循环引用");
});
