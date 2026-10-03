<!-- tags: cloud, azure, iam -->
# Azure Users, Entra ID, and RBAC with Azure CLI

Azure users, groups, roles, managed identities, and [Azure RBAC](https://learn.microsoft.com/azure/role-based-access-control/overview) with the [Azure CLI](https://learn.microsoft.com/cli/azure/).

## Prereqs

Before doing any identity or RBAC work, sign in with the [Azure CLI](https://learn.microsoft.com/cli/azure/) and select the correct subscription. Running commands in the wrong tenant or subscription context is thereby avoided.

```bash
az login
az account set --subscription "<subscription-id-or-name>"
```

Get current subscription info:

```bash
az account show --output table
```

## 1. Get logged-in user ID

One first step is identifying who is currently authenticated. That is useful when checking permissions, troubleshooting access, or using the current object ID in later commands.

### Object ID of signed-in user

This returns the Entra object ID of the currently signed-in user. That ID is needed for role assignments or identity lookups.

```bash
az ad signed-in-user show --query id -o tsv
```

### Show full signed-in user

This returns the full user object for the signed-in account. It includes more than just the ID, such as display name, UPN, and other directory properties.

```bash
az ad signed-in-user show
```

### Get signed-in username

This shows the username from the current Azure account context. It confirms which account is active in the CLI session.

```bash
az account show --query user.name -o tsv
```

## 2. Get a user ID

User lookups are a [Microsoft Entra ID](https://learn.microsoft.com/entra/fundamentals/whatis) task. A frequent input is a UPN or email address, with the object ID used in later automation.

### By UPN/email

This looks up a user by UPN or email and returns the object ID. The object ID is used in RBAC assignments.

```bash
az ad user show --id user@contoso.com --query id -o tsv
```

### List users

This lists users in the tenant in a table format. In large tenants, more targeted queries may be needed.

```bash
az ad user list --output table
```

### Create user

This creates a new Entra user account. In many organizations this is restricted to administrators or delegated identity teams.

```bash
az ad user create \
 --display-name "Test User" \
 --password "TempP@ssw0rd123!" \
 --user-principal-name "testuser@contoso.onmicrosoft.com" \
 --force-change-password-next-sign-in true
```

Notes:
- Creating users requires sufficient Entra permissions.
- In many orgs this is blocked unless you’re an admin.

## 3. Create a group

Groups let you assign permissions once and manage membership separately. This separates membership changes from RBAC assignment changes.

### Create group

This creates a new Entra group with a display name and mail nickname. The group can later be used for membership management and RBAC assignments.

```bash
az ad group create \
 --display-name "app-readers" \
 --mail-nickname "app-readers"
```

### Get group ID

This returns the object ID of the group. That ID is used when adding members or assigning roles.

```bash
az ad group show --group "app-readers" --query id -o tsv
```

### List groups

This lists groups in the tenant. It can be used for inspection or confirming that a group was created successfully.

```bash
az ad group list --output table
```

### Add user to group

This example first resolves the user ID and group ID, then adds the user as a member. This pattern appears in group-based access automation.

```bash
USER_ID=$(az ad user show --id user@contoso.com --query id -o tsv)
GROUP_ID=$(az ad group show --group "app-readers" --query id -o tsv)

az ad group member add --group "$GROUP_ID" --member-id "$USER_ID"
```

### List group members

This lists the members of a group. It is used for validation after adding users or troubleshooting access inherited through group membership.

```bash
az ad group member list --group "$GROUP_ID" --output table
```

## 4. List roles

[Azure RBAC](https://learn.microsoft.com/azure/role-based-access-control/overview) roles define what actions a principal can perform on Azure resources. Before assigning a role, inspect the available built-in definitions.

### Azure RBAC built-in roles

This lists built-in role definitions in table format. It gives a broad overview of the roles available in the current environment.

```bash
az role definition list --output table
```

### Filter one role

This returns the full JSON definition for a specific role. It can be used to inspect allowed actions or compare roles in detail.

```bash
az role definition list --name "Reader" --output json
```

### Common roles

These are some of the most frequently used built-in roles:
- Reader
- Contributor
- Owner
- User Access Administrator
- Storage Blob Data Reader
- Storage Blob Data Contributor

## 5. Assign a role

Role assignment is where Entra identities and Azure RBAC come together. You first identify the principal, then assign a role at the correct scope.

### First get subscription ID

This stores the current subscription ID in a variable. It is reused in later scope definitions.

```bash
SUB_ID=$(az account show --query id -o tsv)
```

### Assign Reader role to a user at subscription scope

This grants the Reader role to a user across the whole subscription. This is a broad scope.

```bash
USER_ID=$(az ad user show --id user@contoso.com --query id -o tsv)

az role assignment create \
 --assignee-object-id "$USER_ID" \
 --assignee-principal-type User \
 --role "Reader" \
 --scope "/subscriptions/$SUB_ID"
```

### Assign role to a group

Assigning a role to a group separates membership changes from RBAC assignment changes. Membership can change over time without changing the RBAC assignment itself.

```bash
GROUP_ID=$(az ad group show --group "app-readers" --query id -o tsv)

az role assignment create \
 --assignee-object-id "$GROUP_ID" \
 --assignee-principal-type Group \
 --role "Reader" \
 --scope "/subscriptions/$SUB_ID"
```

### Assign role at resource group scope

This grants Contributor at the resource group level instead of the whole subscription. Resource group scope is narrower than subscription scope.

```bash
RG="my-rg"

az role assignment create \
 --assignee-object-id "$GROUP_ID" \
 --assignee-principal-type Group \
 --role "Contributor" \
 --scope "/subscriptions/$SUB_ID/resourceGroups/$RG"
```

### List role assignments for a principal

This lists the RBAC assignments for a given principal. It can be used for auditing or checking whether a role assignment already exists.

```bash
az role assignment list --assignee "$USER_ID" --output table
```

## 6. Create a User Assigned Managed Identity (UAMI)

A [User Assigned Managed Identity](https://learn.microsoft.com/entra/identity/managed-identities-azure-resources/overview) is an Azure-managed identity resource that can be attached to workloads. Azure manages the identity lifecycle.

### Create UAMI

This creates a user-assigned managed identity in a resource group and region. The identity can later be attached to supported Azure resources.

```bash
RG="my-rg"
LOCATION="eastus"
UAMI_NAME="my-uami"

az identity create \
 --name "$UAMI_NAME" \
 --resource-group "$RG" \
 --location "$LOCATION"
```

### Get UAMI details

This returns the full managed identity resource. It can be used to inspect all properties after creation.

```bash
az identity show \
 --name "$UAMI_NAME" \
 --resource-group "$RG"
```

### Get UAMI principal ID

The principal ID is the identity object used in RBAC assignments. This is the value used when granting permissions.

```bash
az identity show \
 --name "$UAMI_NAME" \
 --resource-group "$RG" \
 --query principalId -o tsv
```

### Get UAMI resource ID

The resource ID identifies the managed identity resource itself. This is needed when attaching the identity to Azure services.

```bash
az identity show \
 --name "$UAMI_NAME" \
 --resource-group "$RG" \
 --query id -o tsv
```

### Assign a role to UAMI

This grants a data-plane role to the managed identity at resource group scope. This pattern appears in storage, Key Vault, and other service access.

```bash
UAMI_PRINCIPAL_ID=$(az identity show \
 --name "$UAMI_NAME" \
 --resource-group "$RG" \
 --query principalId -o tsv)

az role assignment create \
 --assignee-object-id "$UAMI_PRINCIPAL_ID" \
 --assignee-principal-type ServicePrincipal \
 --role "Storage Blob Data Contributor" \
 --scope "/subscriptions/$SUB_ID/resourceGroups/$RG"
```

## 7. Create a service principal (SP)

A service principal is an identity used by applications, scripts, or automation. Service principals are used in many environments.

### Create SP with Contributor at subscription scope

This creates a service principal and immediately assigns a role. This can grant broad permissions.

```bash
az ad sp create-for-rbac \
 --name "my-app-sp" \
 --role "Contributor" \
 --scopes "/subscriptions/$SUB_ID"
```

This returns:
- `appId`
- `password`
- `tenant`

### Create SP without role assignment

This creates the service principal without assigning RBAC permissions yet. This separates identity creation from authorization.

```bash
az ad sp create-for-rbac --name "my-app-sp2" --skip-assignment
```

### Get SP by appId

This looks up a service principal by application ID. It can be used when the app registration identifier is already known and the corresponding service principal object is needed.

```bash
az ad sp show --id "<appId>"
```

### List service principals

This lists service principals in the tenant. In larger environments, the result set can be large and additional filtering may be needed.

```bash
az ad sp list --output table
```

### Assign a role to SP later

This resolves the service principal object ID and then assigns a Reader role. This pattern is used when the service principal was created earlier without permissions.

```bash
SP_OBJECT_ID=$(az ad sp show --id "<appId>" --query id -o tsv)

az role assignment create \
 --assignee-object-id "$SP_OBJECT_ID" \
 --assignee-principal-type ServicePrincipal \
 --role "Reader" \
 --scope "/subscriptions/$SUB_ID"
```

## 8. Create an app registration

The app registration can be created first and the service principal can be created separately. Separate control over the application object lifecycle is therefore possible.

### Create app

This creates an Entra app registration. The app object represents the application definition, while the service principal represents its identity in the tenant.

```bash
az ad app create --display-name "my-app"
```

### Get app ID

This retrieves the application ID for the app registration. That value is used when creating or looking up the related service principal.

```bash
az ad app list --display-name "my-app" --query "[0].appId" -o tsv
```

### Create SP for that app

This creates a service principal for the existing app registration. This is the next step when the application needs an identity in the tenant.

```bash
APP_ID=$(az ad app list --display-name "my-app" --query "[0].appId" -o tsv)

az ad sp create --id "$APP_ID"
```

## 9. ID lookups

These lookups retrieve IDs used in scripts and identity or RBAC troubleshooting.

### Get tenant ID

This returns the current tenant ID. It is used when configuring authentication or cross-checking the active directory context.

```bash
az account show --query tenantId -o tsv
```

### Get resource group ID

This returns the full resource ID of a resource group. It is used when building scope strings or automation scripts.

```bash
az group show --name my-rg --query id -o tsv
```

### Get current account object details

These commands show the current Azure account context and the signed-in Entra user object. Together they confirm both subscription and identity context.

```bash
az account show
az ad signed-in-user show
```

## 10. Clean up examples

Cleanup commands remove identities and objects that were created for testing or validation.

### Delete group

```bash
az ad group delete --group "$GROUP_ID"
```

### Delete user

```bash
az ad user delete --id user@contoso.com
```

### Delete UAMI

```bash
az identity delete --name "$UAMI_NAME" --resource-group "$RG"
```

### Delete service principal

```bash
az ad sp delete --id "<appId-or-objectId>"
```

### Delete app registration

```bash
az ad app delete --id "<appId>"
```

## Common gotchas

Azure identity work mixes Entra concepts with Azure RBAC concepts. Keeping the distinction clear simplifies CLI usage.

- **Entra ID permissions** are separate from Azure subscription RBAC.
- `az role assignment create` is for **Azure RBAC**.
- `az ad user/group/sp/app ...` works against **Microsoft Entra ID**.
- Creating users/apps/SPs may require admin privileges.
- Managed identities remove the need to store service principal secrets for supported Azure workloads.

## Appendix: Minimal cheat sheet

This appendix keeps commands in a compact form for quick reuse.

```bash
# logged-in user object id
az ad signed-in-user show --query id -o tsv

# user object id
az ad user show --id user@contoso.com --query id -o tsv

# create group
az ad group create --display-name app-readers --mail-nickname app-readers

# get group id
az ad group show --group app-readers --query id -o tsv

# add user to group
az ad group member add --group <group-id> --member-id <user-id>

# assign Reader role
az role assignment create \
 --assignee-object-id <object-id> \
 --assignee-principal-type User \
 --role Reader \
 --scope /subscriptions/<sub-id>

# create uami
az identity create -g my-rg -n my-uami

# create service principal
az ad sp create-for-rbac --name my-sp --role Reader --scopes /subscriptions/<sub-id>
```

## Appendix: Can `az ad sp create-for-rbac` create a role?

A follow-up question is whether a custom role can be created inline while creating a service principal. The answer is no, but the command can assign an existing role.

### Capabilities of `create-for-rbac`

It can:
- create a **service principal**
- optionally **assign an existing Azure RBAC role**

Example:
```bash
az ad sp create-for-rbac \
 --name my-sp \
 --role Reader \
 --scopes /subscriptions/<sub-id>
```

### Limitations of `create-for-rbac`

It **cannot define a new custom role** as part of that command.

So if by “create a role” you mean a **custom Azure RBAC role**, the flow is:

1. **Create the custom role definition**
2. **Then** run `create-for-rbac` using that role name

### Example

#### 1. Create a custom role JSON
```json
{
 "Name": "MyCustomReader",
 "IsCustom": true,
 "Description": "Custom read-only role",
 "Actions": [
    "Microsoft.Resources/subscriptions/resourceGroups/read"
 ],
 "NotActions": [],
 "DataActions": [],
 "NotDataActions": [],
 "AssignableScopes": [
    "/subscriptions/<sub-id>"
 ]
}
```

Save as `role.json`.

#### 2. Create the role
```bash
az role definition create --role-definition role.json
```

#### 3. Use it with `create-for-rbac`
```bash
az ad sp create-for-rbac \
 --name my-sp \
 --role MyCustomReader \
 --scopes /subscriptions/<sub-id>
```

### Skip role assignment during creation

This command skips role assignment during creation:

```bash
az ad sp create-for-rbac --name my-sp --skip-assignment
```

Then assign the custom role later:

```bash
az role assignment create \
 --assignee <appId-or-objectId> \
 --role MyCustomReader \
 --scope /subscriptions/<sub-id>
```

### Important distinction

`create-for-rbac` uses **Azure RBAC roles**, not Entra directory roles.

So:
- **Azure RBAC role**: Reader, Contributor, custom subscription/resource roles → **yes**
- **Entra role**: User Administrator, Global Administrator, etc. → **no**, not via `create-for-rbac`

