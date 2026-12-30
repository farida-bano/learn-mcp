import type { McpServer } from "@modelcontextprotocol/server";
import type { UserScope } from "../scope";
import { describeSchema } from "./describe-schema";
import { answerBusinessQuestion } from "./answer-business-question";
import { compareDesigns } from "./compare-designs";
import { listCompanyMembers } from "./list-company-members";
import { registerListOrders } from "./list-orders";
import { registerSalesSummary } from "./get-sales-summary";
import { registerCreateOrder } from "./create-order";
import { registerCompanySettings } from "./company-settings";
import { registerMemberTools } from "./members";
import { registerPolicyDocuments } from "./policy-documents";
import { registerSearchTools } from "./search";

export function registerTools(server: McpServer, scope: UserScope, origin: string) {
	describeSchema(server, scope);
	answerBusinessQuestion(server, scope);
	compareDesigns(server, scope);
	listCompanyMembers(server, scope);
	registerListOrders(server, scope);
	registerSalesSummary(server, scope);
	registerCreateOrder(server, scope);
	registerCompanySettings(server, scope);
	registerMemberTools(server, scope, origin);
	registerSearchTools(server, scope);
	registerPolicyDocuments(server, scope);
}
