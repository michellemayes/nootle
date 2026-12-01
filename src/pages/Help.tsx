import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { HelpArticle } from "@/components/HelpArticle";
import { PageHeader } from "@/components/PageHeader";
import { McpSetup } from "@/components/McpSetup";

import gettingStartedMd from "@/help/getting-started.md?raw";
import mcpServerMd from "@/help/mcp-server.md?raw";
import llmProvidersMd from "@/help/llm-providers.md?raw";
import troubleshootingMd from "@/help/troubleshooting.md?raw";
import cliToolMd from "@/help/cli-tool.md?raw";

function McpSetupCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Set up</CardTitle>
      </CardHeader>
      <CardContent>
        <McpSetup />
      </CardContent>
    </Card>
  );
}

const tabs = [
  { value: "getting-started", label: "Getting started", content: gettingStartedMd },
  { value: "mcp-server", label: "MCP server", content: mcpServerMd, afterLead: <McpSetupCard /> },
  { value: "cli-tool", label: "CLI tool", content: cliToolMd },
  { value: "llm-providers", label: "LLM providers", content: llmProvidersMd },
  { value: "troubleshooting", label: "Troubleshooting", content: troubleshootingMd },
] as const;

export function HelpPage() {
  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <Tabs defaultValue="getting-started" className="flex flex-1 flex-col gap-0 overflow-hidden">
        <PageHeader
          title="Help"
          description="Setup guides, integrations, and troubleshooting"
          tabs={
            <TabsList>
              {tabs.map((tab) => (
                <TabsTrigger key={tab.value} value={tab.value}>
                  {tab.label}
                </TabsTrigger>
              ))}
            </TabsList>
          }
        />

        {tabs.map((tab) => (
          <TabsContent
            key={tab.value}
            value={tab.value}
            className="mt-0 min-h-0 flex-1 animate-in duration-300 fade-in-0"
          >
            <HelpArticle
              content={tab.content}
              afterLead={"afterLead" in tab ? tab.afterLead : undefined}
            />
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
