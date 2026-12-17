// `node --import ./tests/loader.mjs <test>`: registers the resolve hook.
import { register } from 'node:module';
register('./hooks.mjs', import.meta.url);
