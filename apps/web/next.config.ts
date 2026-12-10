import type { NextConfig } from 'next';

const config: NextConfig = {
  output: 'standalone',
  transpilePackages: ['calendar-mercury-lab'],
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
