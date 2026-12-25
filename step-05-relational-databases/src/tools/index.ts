import type { McpServer } from "@modelcontextprotocol/server";
import type { UserScope } from "../scope";
import { describeSchema } from "./describe-schema";
import { answerBusinessQuestion } from "./answer-business-question";
import { compareDesigns } from "./compare-designs";
import { listCompanyMembers } from "./list-company-members";

export function registerTools(server: McpServer, scope: UserScope) {
	describeSchema(server);
	answerBusinessQuestion(server, scope);
	compareDesigns(server, scope);
	listCompanyMembers(server, scope);
}
