/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    agentUpgrade: 'security',
  },
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ['pdfjs-dist', 'mammoth', '@napi-rs/canvas'],
  outputFileTracingIncludes: {
    '/api/resumes': [
      './node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs',
      './node_modules/pdfjs-dist/cmaps/**/*',
      './node_modules/pdfjs-dist/standard_fonts/**/*',
      './node_modules/@napi-rs/canvas/**/*',
      './node_modules/.pnpm/@napi-rs+canvas-*/node_modules/@napi-rs/canvas-*/**/*',
    ],
    '/api/future-skills': ['./ml/skill-intelligence/data/job-postings/reports/forecasting/*.csv', './ml/skill-intelligence/data/job-postings/reports/forecasting/*.json'],
    '/api/future-skills/recommendations': ['./ml/skill-intelligence/data/job-postings/reports/forecasting/*.csv', './ml/skill-intelligence/data/job-postings/reports/forecasting/*.json'],
    '/api/future-skills/learning-list': ['./ml/skill-intelligence/data/job-postings/reports/forecasting/*.csv', './ml/skill-intelligence/data/job-postings/reports/forecasting/*.json'],
    '/api/forecast/overview': ['./ml/skill-intelligence/data/job-postings/reports/forecasting/forecast_readiness.json'],
    '/api/forecast/personalized': ['./ml/skill-intelligence/data/job-postings/reports/forecasting/forecast_readiness.json'],
    '/api/forecast/generate': ['./ml/skill-intelligence/data/job-postings/reports/forecasting/*.csv', './ml/skill-intelligence/data/job-postings/reports/forecasting/*.json'],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        ],
      },
    ]
  },
}

export default nextConfig
