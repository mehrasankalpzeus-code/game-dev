// Usage: node --import ./tools/register.mjs some-test.mjs
import { register } from 'node:module';
register('./hooks.mjs', import.meta.url);
