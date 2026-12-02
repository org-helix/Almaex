import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@helix-study/shared'],
  serverExternalPackages: ['@electric-sql/pglite'],
};

export default nextConfig;
