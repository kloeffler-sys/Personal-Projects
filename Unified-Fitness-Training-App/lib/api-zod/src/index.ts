export * from "./generated/api";
export * from "./generated/types";
// For PATCH routes with both path and query parameters Orval gives the path
// validator and query type the same name. Keep the validator under that name.
export { UpdateEventParams, UpdateGoalParams, UpdateResultParams } from "./generated/api";
export type {
  UpdateEventParams as UpdateEventQuery,
  UpdateGoalParams as UpdateGoalQuery,
  UpdateResultParams as UpdateResultQuery,
} from "./generated/types";
export * from './generated/api';
export * from './generated/types';
