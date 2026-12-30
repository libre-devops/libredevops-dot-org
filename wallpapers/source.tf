# Custom roles first, then the lookups the assignments need, then the assignments. Everything goes
# through Graph's unified role management API, provider "defender".

resource "msgraph_resource" "role_definition" {
  for_each = var.role_definitions

  url         = local.roles_url
  api_version = var.api_version
  # An empty description clears the old one. The provider does not send a null.
  body = {
    displayName     = each.key
    description     = each.value.description == null ? "" : each.value.description
    rolePermissions = [{ allowedResourceActions = local.sent_permissions[each.key] }]
  }

  update_method           = "PATCH"
  ignore_missing_property = true

  retry = local.retry

  timeouts {
    create = var.timeouts.create
    delete = var.timeouts.delete
    read   = var.timeouts.read
    update = var.timeouts.update
  }
}

# A role given by display name is looked up, so a typo fails the plan naming the role, not the
# apply. A role this call creates is not there yet: use role_definition_keys for those.
data "msgraph_resource" "role_by_name" {
  for_each = local.role_names

  url         = local.roles_url
  api_version = var.api_version

  query_parameters = {
    "$filter" = ["displayName eq '${replace(each.key, "'", "''")}'"]
  }

  response_export_values = {
    found       = "length(value)"
    id          = "value[0].id"
    permissions = "value[0].rolePermissions[].allowedResourceActions[]"
  }

  retry = local.retry

  timeouts {
    read = var.timeouts.read
  }

  lifecycle {
    postcondition {
      condition     = try(self.output.found, 0) == 1
      error_message = try(self.output.found, 0) == 0 ? "No Unified RBAC role is named \"${each.key}\". Use the role's display name exactly as the portal shows it, or role_definition_keys for a role this call creates." : "More than one Unified RBAC role is named \"${each.key}\". Give the role by role_ids instead."
    }
  }
}

# A role given by id is read for its permissions, which the privileged guard needs. A role that is
# not there fails the plan with Graph's 404 for its id.
data "msgraph_resource" "role_by_id" {
  for_each = { for k, c in local.assignments : k => c.role_id if c.role_source == "id" }

  url         = "${local.roles_url}/${each.value}"
  api_version = var.api_version

  response_export_values = {
    permissions = "rolePermissions[].allowedResourceActions[]"
  }

  retry = local.retry

  timeouts {
    read = var.timeouts.read
  }
}

# Scopes are made in the Defender portal and read here by display name.
data "msgraph_resource" "custom_app_scopes" {
  count = length(local.scope_names) > 0 ? 1 : 0

  url         = local.scopes_url
  api_version = var.api_version

  response_export_values = {
    scopes = "value[].{id: id, type: type, name: displayName}"
  }

  retry = local.retry

  timeouts {
    read = var.timeouts.read
  }

  lifecycle {
    postcondition {
      condition = alltrue([
        for n in local.scope_names : length([for s in(self.output.scopes == null ? [] : self.output.scopes) : s if s.name == n]) == 1
      ])
      error_message = "These scope_names match no Unified RBAC scope, or more than one: ${join(", ", [for n in local.scope_names : "\"${n}\"" if length([for s in(self.output.scopes == null ? [] : self.output.scopes) : s if s.name == n]) != 1])}. Scopes are made in the Defender portal, under Permissions, Microsoft Defender XDR, Scopes; give an ambiguous one by app_scope_ids."
    }
  }
}

# Every principal's type, in one call. An id that is not in the directory is left out of the answer.
data "msgraph_resource_action" "principals" {
  count = var.check_principals && local.any_principals ? 1 : 0

  resource_url = "directoryObjects"
  action       = "getByIds"
  method       = "POST"
  api_version  = var.api_version
  body         = { ids = local.principal_ids }

  response_export_values = {
    objects = "value[].{id: id, type: \"@odata.type\"}"
  }

  retry = local.retry

  timeouts {
    read = var.timeouts.read
  }
}

# Graph changes an assignment only when sent the whole of it, and the provider's PATCH sends just what
# changed. So a changed assignment is replaced, the new one made before the old one goes.
resource "terraform_data" "role_assignment_body" {
  for_each = local.assignments

  input = local.assignment_bodies[each.key]
}

resource "msgraph_resource" "role_assignment" {
  for_each = local.assignments

  url         = local.assignments_url
  api_version = var.api_version
  body        = local.assignment_bodies[each.key]

  update_method           = "PATCH"
  ignore_missing_property = true

  retry = local.retry

  timeouts {
    create = var.timeouts.create
    delete = var.timeouts.delete
    read   = var.timeouts.read
    update = var.timeouts.update
  }

  lifecycle {
    create_before_destroy = true
    replace_triggered_by  = [terraform_data.role_assignment_body[each.key]]

    precondition {
      condition     = !var.check_principals || length(local.missing_principals[each.key]) == 0
      error_message = "role_assignments \"${each.value.label}\" names principals that are not in the directory: ${join(", ", local.missing_principals[each.key])}."
    }

    precondition {
      condition     = !var.check_principals || length(local.wrong_type_principals[each.key]) == 0
      error_message = "role_assignments \"${each.value.label}\" names principals that are not users or groups: ${join(", ", local.wrong_type_principals[each.key])}. Unified RBAC assigns users and groups."
    }

    # The privileged guard. Unified RBAC has no conditions and no PIM, so the module holds the line
    # at plan: a privileged role goes to groups, where PIM for Groups can make it just in time, and
    # never to every data source, which would take in services added later without review.
    precondition {
      condition     = !local.guard_applied[each.key] || !each.value.all_data_sources
      error_message = "role_assignments \"${each.value.label}\" gives a privileged role over all_data_sources. Name the data sources instead, or set constrain_privileged = false on the entry."
    }

    precondition {
      condition     = !local.guard_applied[each.key] || !var.check_principals || length(local.non_group_principals[each.key]) == 0
      error_message = "role_assignments \"${each.value.label}\" gives a privileged role to principals that are not groups: ${join(", ", local.non_group_principals[each.key])}. Assign a group, and make membership eligible through PIM for Groups, or set constrain_privileged = false on the entry."
    }
  }
}
# The schema guard: one place where every validation message from the pipeline in locals.tf fails
# the plan together, so an analyst sees every problem across every file in a single run instead of
# fixing them one apply at a time.
resource "terraform_data" "schema_guard" {
  lifecycle {
    precondition {
      condition     = length(local.schema_violations) == 0
      error_message = "${length(local.schema_violations)} detection rule schema problem(s):\n  - ${join("\n  - ", local.schema_violations)}"
    }
  }
}

# In-graph remote validation: each rule's query runs against the tenant's advanced hunting schema
# through the Graph runHuntingQuery action before the rule itself is created or updated, so a query
# that references a missing table or column fails the apply here, with the rule named, instead of
# at rule create. `| take 1` caps the result set (validation needs schema soundness, not data) and
# the response schema, the query's output columns, is tracked in state so column changes surface.
# A query change replaces its action, re-validating exactly when it matters. Gated by
# remote_query_validation because the applying principal needs ThreatHunting.Read.All.
resource "msgraph_resource_action" "validate_queries" {
  for_each = { for k, v in local.rule_bodies : k => v if var.remote_query_validation }

  resource_url = "security"
  action       = "runHuntingQuery"
  method       = "POST"
  api_version  = var.hunting_api_version

  body = {
    Query    = var.remote_validation_append_take ? "${each.value.queryCondition.queryText}\n| take 1" : each.value.queryCondition.queryText
    Timespan = var.remote_validation_timespan
  }

  response_export_values = {
    schema = "schema"
  }

  retry = local.retry

  depends_on = [terraform_data.schema_guard]
}

# One Graph custom detection rule per validated rule, from every source (baseline catalog, the
# analyst YAML directory, and custom_rules). The rule id is client provided (it doubles as the
# for_each key, so plans stay stable and re-creates never collide). An update is a PATCH of each
# top level property that changed, and Graph keeps whatever is left out of one: local.rule_bodies
# leaves nothing out that it can send.
resource "msgraph_resource" "detection_rules" {
  for_each = local.rule_bodies

  url           = "security/rules/detectionRules"
  api_version   = var.api_version
  body          = each.value
  update_method = var.update_method

  response_export_values = {
    id             = "id"
    display_name   = "displayName"
    status         = "status"
    custom_details = "detectionAction.alertTemplate.customDetails"
    tactics        = "detectionAction.alertTemplate.tactics"
  }

  retry = local.retry

  # Rule deletion was observed hanging server side (live, via both the API and the portal), so the
  # delete timeout keeps a wedged delete loud and bounded instead of spinning.
  timeouts {
    create = var.timeouts.create
    delete = var.timeouts.delete
    read   = var.timeouts.read
    update = var.timeouts.update
  }

  # The validation actions must complete first: a rule whose query cannot resolve against the
  # tenant must never deploy. Proven live, where a rule create raced its failing validation before
  # this dependency existed.
  depends_on = [terraform_data.schema_guard, msgraph_resource_action.validate_queries]
}

# MITRE roll ups for the coverage outputs (and the CI coverage report), read straight from the
# authored mitre blocks rather than the deployed rules so a plan can report coverage too.
locals {
  rule_tactics = {
    for k, r in local.rules : k => distinct([
      for m in try(concat(r.raw.alert.mitre, []), []) :
      lookup(local.tactic_canonical, replace(lower(try(tostring(m.tactic), "unknown")), "/[ _-]/", ""), try(tostring(m.tactic), "unknown"))
    ])
  }

  rule_techniques = {
    for k, r in local.rules : k => distinct(flatten([
      for m in try(concat(r.raw.alert.mitre, []), []) : [
        for t in try(concat(m.techniques, []), []) :
        can(tostring(t)) ? [upper(tostring(t))] : concat([try(upper(tostring(t.technique)), "unknown")], [for st in try(concat(t.sub_techniques, []), []) : try(upper(tostring(st)), "unknown")])
      ]
    ]))
  }
}
output "baseline_catalog_keys" {
  description = "Every baseline rule id in this module's catalog (the keys baseline_overrides accepts), whether or not the baseline is enabled."
  value       = sort(local.baseline_ids)
}

output "exclusions" {
  description = "Exclusions as this plan applies them: the line each tuned rule's query ends with, by rule id, and the exclusions past their date that are no longer applied."
  value = {
    applied = { for k, line in local.rule_exclusion_where : k => line if line != "" }
    expired = local.exclusions_expired
  }
}

output "ids" {
  description = "Map of rule id to the Graph detection rule id (client provided, so normally identical; kept as a map for composition symmetry with the estate)."
  value       = { for k, r in msgraph_resource.detection_rules : k => try(tostring(r.output.id), k) }
}

output "ids_zipmap" {
  description = "Map of rule id to {name, id} for easy composition, matching the estate wide zipmap convention."
  value       = { for k, r in msgraph_resource.detection_rules : k => { name = k, id = try(tostring(r.output.id), k) } }
}

output "mitre_coverage" {
  description = "ATT&CK coverage rolled up from the authored mitre blocks: tactics and techniques each map to the rule ids that cover them. Feeds the coverage report and workbooks."
  value = {
    tactics = {
      for t in distinct(flatten(values(local.rule_tactics))) :
      t => sort([for k, ts in local.rule_tactics : k if contains(ts, t)])
    }
    techniques = {
      for t in distinct(flatten(values(local.rule_techniques))) :
      t => sort([for k, ts in local.rule_techniques : k if contains(ts, t)])
    }
  }
}

output "rules" {
  description = "Metadata for every deployed rule: display name, category, source (baseline, custom_detections_dir, or custom_rules), the file it came from, status, schedule, severity, its MITRE tactics and techniques, and the analyst's own metadata block (owner, review_by and the rest), if it has one."
  value = {
    for k, r in local.rules : k => {
      category     = r.category
      display_name = try(tostring(r.raw.display_name), k)
      file         = r.file
      frequency    = try(upper(tostring(r.raw.frequency)), null)
      metadata     = try(r.raw.metadata, null)
      severity     = try(lower(tostring(r.raw.alert.severity)), null)
      source       = r.source
      status       = try(lower(tostring(r.raw.status)), "enabled")
      tactics      = local.rule_tactics[k]
      techniques   = local.rule_techniques[k]
    }
  }
}

output "rules_by_category" {
  description = "Rule ids grouped by category (the analyst facing logical separation: the first level folder for file rules, the category attribute or \"custom\" for HCL rules)."
  value = {
    for c in distinct([for k, r in local.rules : r.category]) :
    c => sort([for k, r in local.rules : k if r.category == c])
  }
}

output "rules_to_replace" {
  description = "Ids of rules that still have custom details or a MITRE mapping in Defender that their file no longer gives. Graph cannot clear either in an update: replace these rules (terraform apply -replace), or give them new ones. Empty is the healthy state."
  value = sort([
    for k, r in local.rules : k if anytrue([
      try(length(local.norm_mitre[k]) == 0 && length(msgraph_resource.detection_rules[k].output.tactics) > 0, false),
      try(length(r.raw.alert.custom_details), 0) == 0 && try(length(msgraph_resource.detection_rules[k].output.custom_details) > 0, false),
    ])
  ])
}

output "rules_using_retired_actions" {
  description = "Files of any rule still using an investigation response action whose removal from the Graph security API Microsoft announced for 2026-10-01 (initiate_investigations, collect_investigation_packages). Empty is the healthy state; surface it in a calling stack to track the migration. checks.tf warns on the same list."
  value       = local.retired_action_rules
}
output "guarded_assignments" {
  description = "The keys of assignments the privileged guard applied to."
  value       = [for k, applied in local.guard_applied : k if applied]
}

output "principal_ids" {
  description = "The distinct principal ids that received an assignment."
  value       = local.principal_ids
}

output "role_assignment_ids" {
  description = "Map of assignment key (\"label|rN\") to the id Graph gave the assignment."
  value       = { for k, r in msgraph_resource.role_assignment : k => r.id }
}

output "role_assignment_ids_zipmap" {
  description = "Map of assignment key to an object of its display name and id, for easy composition."
  value       = { for k, r in msgraph_resource.role_assignment : k => { name = local.display_names[k], id = r.id } }
}

output "role_assignments" {
  description = "Map of assignment key to its id, display name, role, principals and appScopeIds."
  value = {
    for k, r in msgraph_resource.role_assignment : k => {
      id                 = r.id
      display_name       = local.display_names[k]
      role_definition_id = local.role_definition_ids[k]
      principal_ids      = sort(local.assignments[k].principal_ids)
      app_scope_ids      = local.app_scope_ids[k]
    }
  }
}

output "role_definition_ids" {
  description = "Map of custom role name to its role definition id (feed this to role_ids in other calls)."
  value       = { for k, r in msgraph_resource.role_definition : k => r.id }
}

output "role_definition_ids_zipmap" {
  description = "Map of custom role name to an object of its name and id, for easy composition."
  value       = { for k, r in msgraph_resource.role_definition : k => { name = k, id = r.id } }
}

output "role_definitions" {
  description = "Map of custom role name to its id, description, permissions and whether it is privileged."
  value = {
    for k, r in msgraph_resource.role_definition : k => {
      id          = r.id
      description = var.role_definitions[k].description
      permissions = local.sent_permissions[k]
      privileged = anytrue(flatten([
        for a in local.sent_permissions[k] : [
          for i, p in local.privileged_permissions :
          length(regexall(local.privileged_regexes[i], a)) > 0 || length(regexall("^${replace(replace(a, ".", "\\."), "*", ".*")}$", p)) > 0
        ]
      ]))
    }
  }
}

output "scopes" {
  description = "The distinct appScopeIds the assignments cover."
  value       = distinct(flatten(values(local.app_scope_ids)))
}
