import { expect, test } from "vitest";
import { expressions, search } from "../../src/lib/dict";

test("한영 찾기", () => {
  const dict = { "균열": ["chasm, rift, split"], "균열되다": ["to crack"], "안 관련": ["x"] };
  const hits = search("균열", dict);
  expect(hits.map((h) => h.source)).toEqual(["항공정비", "일반", "일반"]);
  expect(hits[0].en).toEqual(["crack"]);
  expect(search("안전결선", {})[0].en[0]).toBe("safety wire");
  expect(search("crack", dict)).toEqual([]);
  expect(expressions(["to tighten up, stiffen [a bolt, a slack rope]"])).toEqual(["tighten up", "stiffen"]);
});
