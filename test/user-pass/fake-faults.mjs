// A model provider that goes wrong on purpose: the "fault:<name>" word in the last message picks how. Everything
// else is answered normally ("answer to: ..."), so a pass can check the app recovers after each fault.
import http from "node:http"

const json = (response, status, value, headers = {}) => { response.writeHead(status, { "content-type": "application/json", ...headers }); response.end(JSON.stringify(value)) }
const sse = (response) => { response.writeHead(200, { "content-type": "text/event-stream" }); return (value) => response.write(`data: ${typeof value === "string" ? value : JSON.stringify(value)}\n\n`) }
const text = (content) => ({ choices: [{ delta: { content } }] })
const delay = (ms) => new Promise((r) => setTimeout(r, ms))

/** What each fault does, and what a person should then be told (checked by the passes). */
export const FAULTS = {
  "401": { about: "the key is refused", expect: /refused the key/i },
  "402": { about: "the account is out of credit", expect: /run out of credit/i },
  "429": { about: "rate limited", expect: /turning requests away/i },
  "500": { about: "the provider fails", expect: /having trouble \(returned 500\)/i },
  "503-html": { about: "a gateway's HTML error page", expect: /having trouble \(returned 503\)/i },
  cut: { about: "the connection drops half way through an answer", expect: /dropped part way through the answer; what arrived is above/i },
  "instream-error": { about: "an error sent inside the stream", expect: /overloaded/i },
  filter: { about: "a content filter blocks the whole answer", expect: /content filter blocked this answer/i },
  "partial-filter": { about: "a content filter cuts an answer off", expect: /first part[\s\S]*content filter stopped this answer here/i },
  refusal: { about: "a structured refusal", expect: /can't help with that request/i },
  empty: { about: "an answer with nothing in it", expect: /empty answer/i },
  garbage: { about: "a line of the stream that is not JSON", expect: /still answered/i },
  badtool: { about: "a tool call with broken arguments", expect: /recovered after a broken tool call/i },
  unknowntool: { about: "a call to a tool that does not exist", expect: /recovered after an unknown tool/i },
  huge: { about: "a 300 KB answer", expect: /end of the huge answer/i },
  "reasoning-only": { about: "thinking and no answer", expect: /empty answer/i },
}

export async function faultModel(id = "fixture") {
  const seen = []
  const server = http.createServer((request, response) => {
    if (request.method === "GET") return json(response, 200, { data: [{ id }] })
    const parts = []
    request.on("data", (d) => parts.push(d))
    request.on("end", async () => {
      const sent = JSON.parse(Buffer.concat(parts).toString("utf8"))
      seen.push(sent)
      const last = sent.messages.at(-1)
      const said = String(sent.messages.filter((m) => m.role === "user").at(-1)?.content ?? "")
      const fault = /fault:([a-z0-9-]+)/.exec(said)?.[1]
      // After a tool result, the turn goes on normally: these say what came back.
      if (last?.role === "tool") {
        const answer = fault === "badtool" ? "recovered after a broken tool call" : fault === "unknowntool" ? "recovered after an unknown tool" : "done"
        const send = sse(response); send(text(answer)); send("[DONE]"); return response.end()
      }
      // A summary request (stream false) is answered plainly.
      if (sent.stream === false) return json(response, 200, { choices: [{ message: { role: "assistant", content: "summary" } }] })
      switch (fault) {
        case "401": return json(response, 401, { error: { message: "Incorrect API key provided: sk-...abcd", type: "invalid_request_error" } })
        case "402": return json(response, 402, { error: { message: "Insufficient credits. Add more using https://example.invalid/credits" } })
        case "429": return json(response, 429, { error: { message: "Rate limit reached for requests" } }, { "retry-after": "1" })
        case "500": return json(response, 500, { error: { message: "Internal server error" } })
        case "503-html": response.writeHead(503, { "content-type": "text/html" }); return response.end("<!DOCTYPE html><html><head><title>503 Service Unavailable</title></head><body><h1>503 Service Temporarily Unavailable</h1><center>cloudflare</center></body></html>")
        case "cut": {
          const send = sse(response)
          for (const word of ["The first part ", "of an answer ", "that never "]) { send(text(word)); await delay(60) }
          return request.socket.destroy()
        }
        case "instream-error": { const send = sse(response); send(text("Starting ")); send({ error: { message: "Upstream provider error: overloaded", code: 502 } }); send("[DONE]"); return response.end() }
        case "filter": { const send = sse(response); send({ choices: [{ delta: {}, finish_reason: "content_filter" }] }); send("[DONE]"); return response.end() }
        case "partial-filter": { const send = sse(response); send(text("Sure, here is the first part")); send({ choices: [{ delta: {}, finish_reason: "content_filter" }] }); send("[DONE]"); return response.end() }
        case "refusal": { const send = sse(response); send({ choices: [{ delta: { refusal: "I can't help with that request." } }] }); send({ choices: [{ delta: {}, finish_reason: "stop" }] }); send("[DONE]"); return response.end() }
        case "empty": { const send = sse(response); send({ choices: [{ delta: {}, finish_reason: "stop" }] }); send("[DONE]"); return response.end() }
        case "garbage": { const send = sse(response); send("{this is not json"); send(text("still answered after a bad line")); send("[DONE]"); return response.end() }
        case "badtool": { const send = sse(response); send({ choices: [{ delta: { tool_calls: [{ index: 0, id: "b1", function: { name: "list_files", arguments: "{not json" } }] } }] }); send("[DONE]"); return response.end() }
        case "unknowntool": { const send = sse(response); send({ choices: [{ delta: { tool_calls: [{ index: 0, id: "u1", function: { name: "launch_rockets", arguments: "{}" } }] } }] }); send("[DONE]"); return response.end() }
        case "huge": { const send = sse(response); const line = "lorem ipsum dolor sit amet ".repeat(40) + "\n"; for (let n = 0; n < 280; n++) send(text(line)); send(text("end of the huge answer")); send("[DONE]"); return response.end() }
        case "reasoning-only": { const send = sse(response); for (const bit of ["Let me think ", "about this ", "carefully."]) send({ choices: [{ delta: { reasoning_content: bit } }] }); send({ choices: [{ delta: {}, finish_reason: "stop" }] }); send("[DONE]"); return response.end() }
        default: { const send = sse(response); send(text("answer to: " + said.slice(0, 60))); send("[DONE]"); return response.end() }
      }
    })
  })
  await new Promise((r) => server.listen(0, "127.0.0.1", r))
  return { url: `http://127.0.0.1:${server.address().port}/v1`, seen, close: () => server.close() }
}
