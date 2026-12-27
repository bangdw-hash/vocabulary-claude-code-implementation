import { beforeEach, expect, test } from "vitest";
import { localDelete, localImport, localList, localReview, localSave } from "../../src/lib/local";

const store = new Map<string, string>();
globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) } as Storage;
beforeEach(() => store.clear());

const input = { expression: " ground ", lemma: "ground", part_of_speech: "", meaning_ko: "접지하다", source_title: "", source_url: "", tags: [], warnings: [] };
const sentences = (["context", "generated"] as const).map((kind) => ({ kind, en: "Ground it.", ko: "접지합니다.", en_origin: "user" as const, ko_origin: "user" as const, alignment: [] }));

test("저장·수정·복습·삭제·복원", () => {
  const id = localSave(input, sentences);
  localSave({ ...input, id, meaning_ko: "접지" }, sentences);
  expect(localList()).toHaveLength(1);
  expect(localList()[0]).toMatchObject({ expression: "ground", meaning_ko: "접지", box: 0 });
  localReview(id, "remembered");
  expect(localList()[0].box).toBe(1);
  const backup = JSON.stringify(localList());
  localDelete(id);
  expect(localList()).toHaveLength(0);
  expect(localImport(backup)).toBe(1);
  expect(() => localImport('[{"id":"x"}]')).toThrow();
  expect(localList()).toHaveLength(1);
});
