import { describe, expect, test } from "bun:test"
import { contextTerms, dropFiller, guard, joinStretches, respell, tidyDictation } from "../src/core/voice-cleanup"

describe("dictation tidying", () => {
  test("a name from the conversation is spelled as written there, when it sounds like what was heard", () => {
    expect(respell("Switch the local model to Quen 3.", ["Qwen"])).toBe("Switch the local model to Qwen 3.")
    expect(respell("Speech goes through sense voice now.", ["SenseVoice"])).toBe("Speech goes through SenseVoice now.")
    expect(respell("Run it with llama cpp on the GPU.", ["llama.cpp"])).toBe("Run it with llama.cpp on the GPU.")
  })
  test("an everyday word is never swallowed into a name, and a different first sound is never a match", () => {
    expect(respell("Switch to Quinn No, GLM for this one.", ["Qwen", "GLM"])).toContain("No,")
    expect(respell("The video should be 10 seconds long.", ["Kling"])).toBe("The video should be 10 seconds long.")
    expect(respell("Check the memory before running the tests.", ["MuMu"])).toBe("Check the memory before running the tests.")
  })
  test("a name said twice and heard two ways is made one", () => {
    expect(tidyDictation("The Riemann hypothesis is famous. I said Reman hypothesis.")).toBe("The Riemann hypothesis is famous. I said Riemann hypothesis.")
  })
  test("filler and stammer go; a meant repeat stays", () => {
    expect(dropFiller("Um, can you, uh, check the logs for errors?")).toBe("Can you check the logs for errors?")
    expect(dropFiller("I think we should we should add a test.")).toBe("I think we should add a test.")
    expect(dropFiller("Rename the file to to do.")).toBe("Rename the file to to do.")
  })
  test("the conversation's rare words and the project's file names are the terms", () => {
    const terms = contextTerms(["Use Qwen3 with sherpa-onnx, and look at serve.ts in the GLM branch."], ["src/web/app.js", "README.md"])
    for (const word of ["Qwen3", "sherpa-onnx", "serve.ts", "GLM", "app.js", "README.md"]) expect(terms).toContain(word)
    expect(terms).not.toContain("Use")
  })
})

describe("the guard: a model's edits are kept only where they can be explained", () => {
  test("an invented word goes back to what was said", () => {
    expect(guard("Run it with LamaCP on a GPU.", "Run it with TensorFlow on a GPU.")).toBe("Run it with LamaCP on a GPU.")
  })
  test("a take-back is applied", () => {
    expect(guard("Schedule the review for 1 pm actually no 2 pm.", "Schedule the review for 2 pm.")).toBe("Schedule the review for 2 pm.")
    expect(guard("Make the button green, no, blue.", "Make the button blue.")).toBe("Make the button blue.")
  })
  test("a spoken command is applied", () => {
    expect(guard("Add a test for the guard, new paragraph, then update the docs.", "Add a test for the guard.\n\nThen update the docs.")).toBe("Add a test for the guard.\n\nThen update the docs.")
  })
  test("a small grammar swap is kept, as Grammarly suggests it", () => {
    expect(guard("I am just testing to see that you can hear me.", "I am just testing to see if you can hear me.")).toBe("I am just testing to see if you can hear me.")
  })
  test("removing words with no take-back near them is undone", () => {
    expect(guard("Render it with seat ants at 720p and keep the audio.", "Render it with 720p.")).toBe("Render it with seat ants at 720p and keep the audio.")
  })
  test("a sound-alike fix, or one of the conversation's words, is kept", () => {
    expect(guard("Render the shot with seed ants.", "Render the shot with Seedance.", ["Seedance"])).toBe("Render the shot with Seedance.")
  })
})

describe("your own words, and the mechanics no model is needed for", () => {
  const own = ["Riemann", "Riemann hypothesis"]
  test("a name you added is spelled your way however it was misheard, and a phrase reaches further than the name", () => {
    expect(tidyDictation("Anyways, Riman hypothesis. The Reiman zeta function.", [], own)).toBe("Anyways, Riemann hypothesis. The Riemann zeta function.")
    expect(tidyDictation("Presumably, the ran hypothesis can be used.", [], own)).toBe("Presumably, the Riemann hypothesis can be used.")
    expect(tidyDictation("The Riemann hypothesis and Riemann.", [], own)).toBe("The Riemann hypothesis and Riemann.")
  })
  test("an ordinary word that sounds like one of yours, or like the conversation's, is left alone", () => {
    for (const said of ["Please remain here.", "It ran fine.", "The Roman empire."]) {
      expect(tidyDictation(said, [], own)).toBe(said)
      expect(tidyDictation(said, ["Riemann"])).toBe(said)
    }
  })
  test("your words win over the conversation's", () => {
    expect(tidyDictation("The Riman sum.", ["Rieman"], ["Riemann"])).toBe("The Riemann sum.")
    expect(tidyDictation("The json file.", [], ["Json"])).toBe("The Json file.")
  })
  test("acronyms are capitals, never inside a path or a file name, and a sheep is a sheep", () => {
    expect(tidyDictation("It was hogging a bunch of ram, and the gpu and cpu too.")).toBe("It was hogging a bunch of RAM, and the GPU and CPU too.")
    for (const said of ["Open src/api/index.ts and api.ts.", "Ram it into the wall.", "Use my-api here."]) expect(tidyDictation(said)).toBe(said)
  })
  test("a comma after an opening word, only where there is no other reading", () => {
    expect(tidyDictation("However the test failed.")).toBe("However, the test failed.")
    for (const said of ["However you do it, test it.", "Before it was released, we tested it."]) expect(tidyDictation(said)).toBe(said)
  })
  test("a pause for thought is not the end of a sentence; a real end is", () => {
    expect(joinStretches(["The hypothesis can be.", "Easily used."])).toBe("The hypothesis can be easily used.")
    expect(joinStretches(["Talk to.", "Shawn about it."])).toBe("Talk to Shawn about it.")
    expect(joinStretches(["It works.", "Ship it.", ""])).toBe("It works. Ship it.")
  })
})
