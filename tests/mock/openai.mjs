// 테스트 전용 OpenAI Responses API 모의 서버. 실제 AI 결과가 아니다.
import http from "node:http";
import { fixture } from "../unit/fixture.ts";

http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const sent = JSON.parse(body);
    const result = structuredClone(fixture);
    if (sent.input.includes("MISMATCH")) result.same_meaning = false;
    res.setHeader("Content-Type", "application/json");
    // 첫 번째 여분 메시지는 파서가 건너뛰어야 한다.
    res.end(JSON.stringify({ output: [
      { type: "message", content: [{ type: "output_text", text: "ok" }] },
      { type: "message", content: [{ type: "output_text", text: JSON.stringify(result) }] },
    ] }));
  });
}).listen(8787, "0.0.0.0");
