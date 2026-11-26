import { INestApplication } from '@nestjs/common';

export function setupCors(app: INestApplication): void {
  const configuredOrigins = process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(',').map((o) => o.trim())
    : [];
  const allowedOrigins =
    process.env.NODE_ENV === 'production'
      ? configuredOrigins.length > 0
        ? configuredOrigins
        : ['https://app.smatal.com']
      : [
          'http://localhost:3000',
          'http://127.0.0.1:3000',
          ...configuredOrigins,
        ];

  app.enableCors({
    origin: allowedOrigins,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'x-correlation-id', 'x-company-id', 'x-user-id'],
    exposedHeaders: [
      'x-correlation-id',
      'X-Validation-Errors',
      'X-Validation-Warnings',
      'X-Resolved-Keys',
      'X-Unresolved-Keys',
      'Content-Disposition',
    ],
  });
}
