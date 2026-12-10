import type { NextConfig } from 'next';

const config: NextConfig = {
  // @rhrosa/contracts é compilado para dist; o Next só precisa resolvê-lo pelo workspace.
  poweredByHeader: false,
};

export default config;
