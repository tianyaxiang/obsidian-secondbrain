// The made-up large vault of `pnpm bench` and `pnpm test:obsidian --large`: 11,571 notes with 26,700 tasks, from
// everyday notes, daily notes, projects, notes and clips, and 6,000 more tasks in the archive, which only reviews count.
// Dates are counted from `today`.
const pad = (value) => String(value).padStart(2, '0');

export function largeVault(today) {
  const day = (offset) => {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  };
  // Every fifth task is a sub-task; some are due, planned or done, most have no date.
  const tasks = (count, seed) =>
    Array.from({ length: count }, (_, index) => {
      const roll = (seed * 31 + index * 17) % 100;
      const date =
        roll < 20 ? ` 📅 ${day((roll % 40) - 10)}` : roll < 35 ? ` ⏳ ${day(roll % 14)}` : '';
      const done = roll > 80 ? ` ✅ ${day(-(roll % 9))}` : '';
      return `${index % 5 === 1 ? '    ' : ''}- [${done ? 'x' : ' '}] 任务 ${seed}-${index} 一些描述 [[链接${index % 10}]]${date}${done}`;
    }).join('\n');

  const files = {};
  for (let index = 0; index < 6000; index++)
    files[`日常/${Math.floor(index / 500)}/笔记${index}.md`] =
      `# 笔记 ${index}\n\n正文\n\n${index % 3 ? '- 普通列表' : tasks(8, index)}\n`;
  for (let index = 0; index < 1500; index++)
    files[`日记/${day(-index)}.md`] = `# ${day(-index)}\n\n${tasks(4, index + 9000)}\n`;
  for (let index = 0; index < 300; index++)
    files[`第二大脑/项目/项目${index}.md`] =
      `---\nstatus: ${['进行中', '计划中', '暂停', '已完成'][index % 4]}\ndeadline: ${day(index % 60)}\n` +
      `created: ${day(-(index % 30))}\narea: "[[领域${index % 50}]]"\ngoal: "[[目标${index % 20}]]"\n---\n` +
      `## 任务\n\n${tasks(15, index + 20000)}\n`;
  for (let index = 0; index < 50; index++) files[`第二大脑/领域/领域${index}.md`] = '';
  for (let index = 0; index < 20; index++)
    files[`第二大脑/目标/目标${index}.md`] = '---\nstatus: 进行中\n---\n';
  for (let index = 0; index < 200; index++)
    files[`第二大脑/人员/人员${index}.md`] =
      `---\norganization: 公司${index % 9}\nrole: 角色\nbirthday: 1990-${day(index % 300).slice(5)}\n` +
      `contact_every: ${[7, 30, 90][index % 3]}\n---\n`;
  for (let index = 0; index < 2000; index++)
    files[`第二大脑/笔记/笔记${index}.md`] =
      `---\ntype: ${['读书笔记', '会议记录', '想法'][index % 3]}\nproject: "[[项目${index % 300}]]"\n` +
      `area: "[[领域${index % 50}]]"\n---\n正文\n`;
  for (let index = 0; index < 500; index++)
    files[`第二大脑/收件箱/剪藏${index}.md`] = '---\ntype: 网页剪藏\n---\n摘录\n';
  files['第二大脑/收件箱/任务收件箱.md'] = tasks(200, 77777);
  for (let index = 0; index < 1000; index++)
    files[`第二大脑/归档/项目/旧项目${index}.md`] =
      `---\nstatus: 已完成\narchived: ${day(-(index % 300))}\n---\n${Array.from(
        { length: 6 },
        (_, task) => `- [x] 旧任务 ${index}-${task} ✅ ${day(-((index + task * 13) % 360))}`,
      ).join('\n')}\n`;
  return files;
}
