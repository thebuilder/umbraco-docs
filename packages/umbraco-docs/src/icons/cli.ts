#!/usr/bin/env node
import { loadConfigFile } from "../config-file.js";
import { generateIcons } from "./generator.js";

const { check, config } = await loadConfigFile(process.argv.slice(2));
const names = await generateIcons(config.publicDir, { check });
console.log(`${check ? "Checked" : "Generated"} ${names.join(" and ")}.`);
