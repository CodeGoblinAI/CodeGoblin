// A language server that knows one thing: a line with BROKEN in it is an error. Enough to test the client's
// framing, its open-then-change flow and its wait for fresh diagnostics, without a real server installed.
let pending = Buffer.alloc(0)
const send = (message: object) => {
  const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...message }), "utf8")
  process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`)
  process.stdout.write(body)
}
const publish = (uri: string, version: number, text: string) => {
  const diagnostics = text.split("\n").flatMap((line, index) => {
    const at = line.indexOf("BROKEN")
    return at < 0 ? [] : [{ range: { start: { line: index, character: at }, end: { line: index, character: at + 6 } }, severity: 1, message: "this is broken" }, { range: { start: { line: index, character: 0 }, end: { line: index, character: 1 } }, severity: 2, message: "only a warning" }]
  })
  // Like a real server, after a moment of thought.
  setTimeout(() => send({ method: "textDocument/publishDiagnostics", params: { uri, version, diagnostics } }), 50)
}
process.stdin.on("data", (chunk: Buffer) => {
  pending = Buffer.concat([pending, chunk])
  for (;;) {
    const split = pending.indexOf("\r\n\r\n")
    if (split < 0) return
    const length = Number(/content-length:\s*(\d+)/i.exec(pending.subarray(0, split).toString())?.[1])
    if (pending.length < split + 4 + length) return
    const message = JSON.parse(pending.subarray(split + 4, split + 4 + length).toString("utf8"))
    pending = pending.subarray(split + 4 + length)
    if (message.method === "initialize") send({ id: message.id, result: { capabilities: { textDocumentSync: 1 } } })
    else if (message.method === "textDocument/didOpen") publish(message.params.textDocument.uri, message.params.textDocument.version, message.params.textDocument.text)
    else if (message.method === "textDocument/didChange") publish(message.params.textDocument.uri, message.params.textDocument.version, message.params.contentChanges[0].text)
    else if (message.method === "exit") process.exit(0)
  }
})
