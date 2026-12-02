import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@helix-study/shared'],
  serverExternalPackages: ['@electric-sql/pglite'],
  // Web and desktop clients call the API from another origin. Auth is a bearer token, never
  // a cookie, so allowing any origin exposes nothing a page could use without the token.
  async headers() {
    return [
      {
        source: '/api/:path*',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Access-Control-Allow-Methods', value: 'GET, POST, PATCH, DELETE, OPTIONS' },
          { key: 'Access-Control-Allow-Headers', value: 'authorization, content-type' },
          { key: 'Access-Control-Max-Age', value: '86400' },
        ],
      },
    ];
  },
};

export default nextConfig;
