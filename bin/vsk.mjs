#!/usr/bin/env node
import { runCli } from '../cli/run.mjs';

runCli().catch(error => {
  console.error('Unhandled Execution Error:', error);
  process.exitCode = 1;
});
