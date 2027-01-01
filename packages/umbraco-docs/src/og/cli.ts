#!/usr/bin/env node
import { loadConfigFile } from "../config-file.js";
import { generateOgImages } from "./generator.js";

const { check, config } = await loadConfigFile(process.argv.slice(2));
const cards = await generateOgImages(config, { check });
console.log(`${check ? "Checked" : "Generated"} ${cards.length} Open Graph image${cards.length === 1 ? "" : "s"}.`);
