import { describe, it, expect } from 'vitest';
import { extractEnvironmentFromCollection } from './importEnv';
import { parseOpenAPIWithEnv } from './openapi';
import { parsePostmanCollection } from './postman';

describe('importEnv & OpenAPI auto-environment', () => {
  it('extracts Postman collection variables and missing {{var}} placeholders into an environment', () => {
    const postmanJson = {
      info: {
        name: 'Orders API',
        schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
      },
      variable: [
        { key: 'baseUrl', value: 'https://orders.example.com' },
        { key: 'disabledVar', value: 'off', disabled: true },
      ],
      item: [
        {
          name: 'Get Order',
          request: {
            method: 'GET',
            url: '{{baseUrl}}/orders/{{orderId}}',
            header: [{ key: 'Authorization', value: 'Bearer {{token}}' }],
          },
        },
      ],
    };

    const collection = parsePostmanCollection(postmanJson);
    const env = extractEnvironmentFromCollection(postmanJson, collection);

    expect(env).not.toBeNull();
    expect(env!.name).toBe('Orders API');
    expect(env!.variables.map(v => [v.key, v.value, v.enabled])).toEqual([
      ['baseUrl', 'https://orders.example.com', true],
      ['disabledVar', 'off', false],
      ['orderId', '', true],
      ['token', '', true],
    ]);
  });

  it('extracts baseUrl, server variables, and path param defaults from OpenAPI 3 specs', () => {
    const openApiSpec = JSON.stringify({
      openapi: '3.0.0',
      info: { title: 'Users Service', version: '1.0.0' },
      servers: [
        {
          url: 'https://api.example.com/{apiVersion}',
          variables: {
            apiVersion: { default: 'v2' },
          },
        },
      ],
      paths: {
        '/users/{userId}': {
          get: {
            summary: 'Get User',
            parameters: [
              {
                name: 'userId',
                in: 'path',
                required: true,
                schema: { type: 'string', default: 'usr_42' },
              },
            ],
          },
        },
      },
    });

    const { collection, environment } = parseOpenAPIWithEnv(openApiSpec, 'users.json');

    expect(collection.requests).toHaveLength(1);
    expect(collection.requests[0].url).toBe('{{baseUrl}}/users/{{userId}}');

    expect(environment).not.toBeNull();
    expect(environment!.name).toBe('Users Service');
    expect(environment!.variables.map(v => [v.key, v.value])).toEqual([
      ['apiVersion', 'v2'],
      ['baseUrl', 'https://api.example.com/{{apiVersion}}'],
      ['userId', 'usr_42'],
    ]);
  });

  it('supports Swagger 2.0 host/basePath/schemes when creating default environment', () => {
    const swagger2 = JSON.stringify({
      swagger: '2.0',
      info: { title: 'Legacy Billing', version: '2.0' },
      host: 'billing.internal',
      basePath: '/api',
      schemes: ['http'],
      paths: {
        '/invoices/{invoiceId}': {
          get: {
            summary: 'Get Invoice',
            parameters: [
              { name: 'invoiceId', in: 'path', type: 'string', example: 'inv-9' },
            ],
          },
        },
      },
    });

    const { collection, environment } = parseOpenAPIWithEnv(swagger2, 'billing.json');
    expect(collection.requests[0].url).toBe('{{baseUrl}}/invoices/{{invoiceId}}');
    expect(environment!.variables.map(v => [v.key, v.value])).toEqual([
      ['baseUrl', 'http://billing.internal/api'],
      ['invoiceId', 'inv-9'],
    ]);
  });
});
