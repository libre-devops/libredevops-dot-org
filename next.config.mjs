import { fileURLToPath } from 'node:url';

import nextra from 'nextra';

const withNextra = nextra({
  search: true,
  mdxOptions: {
    rehypePrettyCodeOptions: {
      // Drawn for the #0d1117 that code blocks have here (--cb-bg), so comments are readable.
      theme: 'github-dark-default'
    }
  }
});

const config = withNextra({
  output: 'export',
  trailingSlash: true,
  images: {
    // Static export cannot run the optimizer, so images pass through as-is.
    // Card logos are self-hosted under public/assets/icons, so no remote hosts are allowed.
    unoptimized: true
  },
  reactStrictMode: true,
  poweredByHeader: false
});

// Loaders run from the last to the first, so this one gets what Nextra made of the page.
const plainPunctuation = fileURLToPath(new URL('./scripts/plain-punctuation.cjs', import.meta.url));
for (const rule of Object.values(config.turbopack.rules)) {
  if (rule.as === '*.tsx') rule.loaders.unshift(plainPunctuation);
}

export default config;
