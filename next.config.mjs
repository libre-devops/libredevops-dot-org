import nextra from 'nextra';

const withNextra = nextra({
  search: true,
  mdxOptions: {
    rehypePrettyCodeOptions: {
      theme: 'github-dark'
    }
  }
});

export default withNextra({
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