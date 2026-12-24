import { boolean, date, integer, pgTable, primaryKey, serial, text, timestamp, unique } from "drizzle-orm/pg-core";
import { trainingPlansTable } from "./training-plans";
import { usersTable } from "./users";
import { workoutTemplatesTable } from "./workout-templates";

export const planInvitesTable = pgTable("plan_invites", {
  planId: integer("plan_id").primaryKey().references(() => trainingPlansTable.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const planFollowsTable = pgTable("plan_follows", {
  id: serial("id").primaryKey(),
  sourcePlanId: integer("source_plan_id").notNull().references(() => trainingPlansTable.id, { onDelete: "cascade" }),
  copyPlanId: integer("copy_plan_id").notNull().unique().references(() => trainingPlansTable.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  shareProgress: boolean("share_progress").notNull(),
  joinedOn: date("joined_on", { mode: "string" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [unique().on(table.sourcePlanId, table.userId)]);

export const planFollowTemplatesTable = pgTable("plan_follow_templates", {
  followId: integer("follow_id").notNull().references(() => planFollowsTable.id, { onDelete: "cascade" }),
  // Retain the mapping after either athlete deletes a template.
  sourceTemplateId: integer("source_template_id").notNull(),
  templateId: integer("template_id").references(() => workoutTemplatesTable.id, { onDelete: "set null" }),
}, table => [primaryKey({ columns: [table.followId, table.sourceTemplateId] })]);
