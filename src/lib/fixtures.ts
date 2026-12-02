import { readFile } from "node:fs/promises";
import { join } from "node:path";
import examples from "../../fixtures/manifest.json";
import { defaultModel, type Input } from "./gemini";
import { normalizeNotice } from "./notice";

export const fixtureImage = () => readFile(join(process.cwd(), "fixtures", "notices", "01.png"));

export function fixtureInput(example: (typeof examples)[number]): Promise<Input> {
  return example.input === "image"
    ? fixtureImage().then((image) => ({ image, mimeType: "image/png" }))
    : Promise.resolve({ text: example.text });
}

export async function replayFixture(input: Input, cardDate?: string) {
  const id = "text" in input
    ? examples.find((example) => example.input === "text" && example.text === input.text)?.id
    : (await fixtureImage()).equals(input.image) ? "01" : undefined;
  if (!id) return null;

  const name = join(process.cwd(), "fixtures", "recorded", id + ".json");
  let recording: { model: string; raw: string };
  try {
    recording = JSON.parse(await readFile(name, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return null;
  }
  return {
    notice: normalizeNotice(JSON.parse(recording.raw), "text" in input ? input.text : undefined, cardDate),
    model: recording.model || defaultModel,
  };
}
