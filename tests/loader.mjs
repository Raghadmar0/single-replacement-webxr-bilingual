// Resolve 'three' and 'three/addons/*' to the stub when testing in Node.
import { register } from 'node:module';
register('./hooks.mjs', import.meta.url);
