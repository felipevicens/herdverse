// Recolors the claude sprite with the viewer's own code and puts the wizard hat on it.
// Usage: node creature.mjs <in.rgba> <out.rgba> <hue> <accessory>   (64x64 RGBA raw)
import fs from 'node:fs';
import { retintPixels } from '../../web/sprites.js';
import { applyAccessory } from '../../web/accessories.js';

const [, , inFile, outFile, hue, acc] = process.argv;
let data = new Uint8ClampedArray(fs.readFileSync(inFile));
data = retintPixels(data, Number(hue));
data = applyAccessory(data, 'down', acc);
fs.writeFileSync(outFile, Buffer.from(data));
