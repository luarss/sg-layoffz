const { siteUrl } = require('./site.config');

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',
  images: { unoptimized: true },
  env: { NEXT_PUBLIC_SITE_URL: siteUrl },
};

module.exports = nextConfig;
