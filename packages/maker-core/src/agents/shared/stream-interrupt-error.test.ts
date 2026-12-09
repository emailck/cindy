import { describe, expect, it } from 'vitest';

import { isStreamInterruptedErrorMessage } from './stream-interrupt-error.js';

describe('isStreamInterruptedErrorMessage', () => {
  // d0465c5cb8: the LiteLLM fixture did not cover native Codex terminal messages.
  it.each([
    'The request failed during streaming.',
    'The request failed during streaming',
    'stream disconnected before completion: stream closed before response.completed',
  ])('matches only the bare native stream failure: %s', message => {
    expect(isStreamInterruptedErrorMessage(` ${message} \n`)).toBe(true);
    expect(isStreamInterruptedErrorMessage(`Reconnecting... 2/5 (${message})`)).toBe(false);
    for (const status of [502, 503, 504]) {
      expect(isStreamInterruptedErrorMessage(`${message} (HTTP ${status})`)).toBe(false);
    }
  });

  it('matches the observed Pi + LiteLLM envelope', () => {
    expect(
      isStreamInterruptedErrorMessage(
        'OpenAI API error (500): {"message":"litellm.APIError: Response API in-stream error","type":null,"param":null,"code":"500"}',
      ),
    ).toBe(true);
    expect(
      isStreamInterruptedErrorMessage('litellm.APIError: Response API in-stream error'),
    ).toBe(true);
  });

  it('does not treat ordinary 5xx / overload / overflow as a stream interrupt', () => {
    expect(isStreamInterruptedErrorMessage('provider 500 from upstream')).toBe(false);
    expect(isStreamInterruptedErrorMessage('HTTP status 529: overloaded')).toBe(false);
    expect(
      isStreamInterruptedErrorMessage(
        "This model's maximum prompt length is 500000 but the request contains 978177 tokens.",
      ),
    ).toBe(false);
    expect(isStreamInterruptedErrorMessage('OpenAI API error (400): invalid_prompt')).toBe(false);
    expect(isStreamInterruptedErrorMessage('')).toBe(false);
  });
});
