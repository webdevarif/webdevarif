import "server-only";

import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

import type { ApiKeyRow } from "@kit/database";

import { TOOLS, getTool } from "@/lib/toolbox/registry";
import { keyCanUse, runTool, toMcpText } from "@/lib/toolbox/run";
import { allToolSpecs, toolMarkdown, toolSpec, toolboxMarkdown } from "@/lib/toolbox/spec";
import { TOOL_GROUPS } from "@/lib/toolbox/types";

function text(body: string, isError = false) {
  return { content: [{ type: "text" as const, text: body }], ...(isError ? { isError: true } : {}) };
}

/**
 * Mount every toolbox tool on an MCP server, plus `toolbox_docs`.
 *
 * Every tool is listed for every key (so an agent can see what exists), and
 * each call re-checks the key's scope before doing any work.
 */
export function registerToolboxTools(
  server: Pick<McpServer, "registerTool">,
  key: ApiKeyRow,
  baseUrl: string,
): void {
  for (const tool of TOOLS) {
    const readOnly = tool.scope !== "media:write";
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: `${tool.summary}\n\nScope: ${tool.scope}. Typical time: ${tool.speed}. Cost: ${tool.cost}${
          tool.notes?.length ? `\nNote: ${tool.notes.join(" ")}` : ""
        }\nCall toolbox_docs with name="${tool.name}" for how it works and the output fields.`,
        inputSchema: tool.input,
        annotations: { readOnlyHint: readOnly, openWorldHint: true },
      },
      async (args: unknown) => {
        if (!keyCanUse(key, tool)) {
          return text(
            `Refused: this API key is missing the '${tool.scope}' scope. Add it in the dashboard under Projects → API Keys, then reconnect.`,
            true,
          );
        }
        const r = await runTool(tool, args, { userId: key.userId });
        if (!r.ok) return text(`${r.code}: ${r.message}`, true);
        return text(toMcpText(r.data));
      },
    );
  }

  server.registerTool(
    "toolbox_docs",
    {
      title: "Toolbox documentation",
      description:
        "Full documentation for the toolbox: what each tool does, how it works, its input fields and its output. Pass a tool name for one tool, a group for one group, or nothing for the index.",
      inputSchema: z.object({
        name: z.string().optional().describe("Tool name, e.g. gm_search. Omit for the index."),
        group: z.enum(TOOL_GROUPS.map((g) => g.id) as [string, ...string[]]).optional().describe("Only this group."),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ name, group }: { name?: string; group?: string }) => {
      if (name) {
        const tool = getTool(name);
        if (!tool) return text(`No tool named '${name}'. Call toolbox_docs with no arguments for the list.`, true);
        return text(toolMarkdown(toolSpec(tool), baseUrl));
      }
      if (group) {
        const specs = allToolSpecs().filter((s) => s.group === group);
        return text(specs.map((s) => toolMarkdown(s, baseUrl)).join("\n"));
      }
      const lines = TOOL_GROUPS.map((g) => {
        const items = TOOLS.filter((t) => t.group === g.id).map(
          (t) => `  - ${t.name} — ${t.title} [${t.scope}${keyCanUse(key, t) ? "" : ", NOT granted to this key"}]`,
        );
        return `${g.label}: ${g.blurb}\n${items.join("\n")}`;
      });
      return text(
        `${TOOLS.length} toolbox tools. Call toolbox_docs with name=<tool> for details.\n\n${lines.join("\n\n")}\n\nFull markdown: ${baseUrl}/api/v1/tools?format=md`,
      );
    },
  );
}

export { toolboxMarkdown };
