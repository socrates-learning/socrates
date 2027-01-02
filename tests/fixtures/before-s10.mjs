import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Only the reviewed website entry and exact proxy changes project to S9.
// Runtime tests load the live proxy and informational pages directly.
const reviewed = {
  "app/website/about/page.tsx": "4ee85d4db092b26b96166d3346c193553d3ebc6bd03d26f878deb862429175e8",
  "app/website/contact/page.tsx": "2edd3db4821fffb6904eac10c391af29941feebe86317e470361e7730b8110bd",
  "app/website/features/page.tsx": "acca91eb6ed78b5f0868436e49134ec2e60ddcf41bade11ffb515217d0178889",
  "app/website/how-it-works/page.tsx": "8b902f0a261bbf435f1f49320b345ddce8c925da40e3a1b9557ba22bb8092ea8",
  "app/website/layout.tsx": "e8e5f769b1041f545ba826de873452a5435b6dd43a1c8be9a28bdb88ffdee124",
  "app/website/page.tsx": "3d31813a02dcc80d916ea431a56a4a8152c57c1a30d0b1713bb8f8a3f210d63c",
  "app/website/pricing/page.tsx": "529c25f99287e3a3fe4090a6c2196954c2a83ba139f2e6c043e0555e234c3073",
  "proxy.ts": "31328af945804a507034f3ac33e7afbb257e6dd13aff389743a8a96f3e8de656"
};
export function beforeS10(path, source) {
  // S8.7 exact projection. Any other edit must remain visible to preservation tests.
  if (path === 'proxy.ts' && createHash('sha256').update(source).digest('hex') === '4491b6af9341a9a5340804735afa00a28c7d30c93f13cedab73dda00a093509a') {
    source = execFileSync('git', ['show', '5a96a3fb68e29ea862496ee988e1aca0d487ff7a:' + path], {
      cwd: fileURLToPath(new URL('../../', import.meta.url)), encoding: 'utf8',
    });
  }
  if (!Object.hasOwn(reviewed, path) || createHash('sha256').update(source).digest('hex') !== reviewed[path]) return source;
  return execFileSync('git', ['show', '39b4cd6b4429c77ff5747a031308ad1b251688c9:' + path], {
    cwd: fileURLToPath(new URL('../../', import.meta.url)), encoding: 'utf8',
  });
}
