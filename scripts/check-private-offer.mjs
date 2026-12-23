import { readFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import core from "../tools/offer-compare/js/core.js";

const file = new URL("../tools/offer-compare/data/private.json", import.meta.url);
try {
    const source = await readFile(file, "utf8");
    const { state, validation } = core.parseState(JSON.parse(source));
    if (!validation.valid || !isDeepStrictEqual(state, core.parseState(state).state)) {
        throw new Error("Invalid Offer data");
    }
    console.log("Private Offer data passed validation and normalization checks");
} catch (error) {
    // Never print the user's JSON or parser excerpts.
    console.error(error.code === "ENOENT" ? "No local private.json found" :
        "Could not read or validate private.json. Check the JSON format and Offer fields.");
    process.exitCode = 1;
}
