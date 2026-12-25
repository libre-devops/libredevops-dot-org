'use client';

import dynamic from 'next/dynamic';

// Every docs page is the same route, so a tool imported straight into its own page is downloaded by
// all of them. Import the tools from here instead: each is a file of its own that only its page loads.
export const AzureNameGenerator = dynamic(() => import('../azure-name-generator').then((m) => m.AzureNameGenerator));
export const FederatedCredentialBuilder = dynamic(() => import('./federated-credential-builder').then((m) => m.FederatedCredentialBuilder));
export const AzureNamingTable = dynamic(() => import('../azure-naming-table').then((m) => m.AzureNamingTable));
export const OtherNamingTable = dynamic(() => import('../azure-naming-table').then((m) => m.OtherNamingTable));
export const RegionCodes = dynamic(() => import('../azure-naming-table').then((m) => m.RegionCodes));
export const IsocEstimator = dynamic(() => import('../isoc-estimator').then((m) => m.IsocEstimator));
export const ModuleCatalog = dynamic(() => import('../module-catalog').then((m) => m.ModuleCatalog));
export const PlanReview = dynamic(() => import('./plan-review').then((m) => m.PlanReview));
export const QueryCheck = dynamic(() => import('./query-check').then((m) => m.QueryCheck));
export const SecurityTablesTable = dynamic(() => import('../security-tables').then((m) => m.SecurityTablesTable));
export const RuleScheduleCheck = dynamic(() => import('./rule-schedule-check').then((m) => m.RuleScheduleCheck));
export const IndicatorPivot = dynamic(() => import('./indicator-pivot').then((m) => m.IndicatorPivot));
export const ModuleCallCheck = dynamic(() => import('./module-call-check').then((m) => m.ModuleCallCheck));
export const AzurermUpgradeCheck = dynamic(() => import('./azurerm-upgrade-check').then((m) => m.AzurermUpgradeCheck));
export const RoleFinder = dynamic(() => import('./role-finder').then((m) => m.RoleFinder));
export const WorkloadNamer = dynamic(() => import('./workload-namer').then((m) => m.WorkloadNamer));
export const GraphPermissionFinder = dynamic(() => import('./graph-permission-finder').then((m) => m.GraphPermissionFinder));
export const WatchlistBuilder = dynamic(() => import('./watchlist-builder').then((m) => m.WatchlistBuilder));
export const SubnetPlanner = dynamic(() => import('./subnet-planner').then((m) => m.SubnetPlanner));
export const PortalMoveCheck = dynamic(() => import('./portal-move-check').then((m) => m.PortalMoveCheck));
export const PrivateEndpointLookup = dynamic(() => import('./private-endpoint-lookup').then((m) => m.PrivateEndpointLookup));
