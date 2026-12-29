import type { NextConfig } from 'next';

const config: NextConfig = {
  output: 'standalone',
  transpilePackages: ['calendar-mercury-lab'],
  async headers() {
    return [
      {
        // 관리자 콘솔 문서와 API 응답은 브라우저·프록시 캐시에 남기지 않는다.
        source: '/admin',
        headers: [
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
      {
        source: '/admin/:path*',
        headers: [
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
      {
        source: '/api/admin/:path*',
        headers: [{ key: 'Cache-Control', value: 'no-store' }],
      },
    ];
  },
  async rewrites() {
    if (process.env.NODE_ENV !== 'development') return [];

    return [
      {
        source: '/api/auth/callback/keycloak',
        destination: 'http://localhost:4000/api/auth/oidc/callback',
      },
    ];
  },
};

export default config;
