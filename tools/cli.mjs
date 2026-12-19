// The single entry for development tasks: node tools/cli.mjs <command> [arguments].
import { COMMANDS } from './commands/index.mjs';

function usage() {
  const lines = COMMANDS.map((command) => `  ${command.name.padEnd(8)} ${command.description}`);
  return `用法：node tools/cli.mjs <命令> [参数]\n\n${lines.join('\n')}`;
}

const [name, ...args] = process.argv.slice(2);
const command = COMMANDS.find((candidate) => candidate.name === name);
if (!command) {
  console.error(name ? `未知命令：${name}\n\n${usage()}` : usage());
  process.exitCode = 1;
} else {
  try {
    const code = await command.run(args);
    if (typeof code === 'number') process.exitCode = code;
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
