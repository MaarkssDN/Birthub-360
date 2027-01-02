import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import React from 'react';

// Import pages to smoke test
import PrivacyPolicy from '@/pages/PrivacyPolicy.js';
import TermsOfUse from '@/pages/TermsOfUse.js';

describe('Smoke tests for previously ignored React components', () => {
  it('renders PrivacyPolicy without crashing', () => {
    const { container } = render(<PrivacyPolicy />);
    expect(container).toBeTruthy();
  });

  it('renders TermsOfUse without crashing', () => {
    const { container } = render(<TermsOfUse />);
    expect(container).toBeTruthy();
  });



});
