---
title: Figma Task Checklist (user/agent intents × Plugin-API feasibility)
created: 2026-06-23T15:30:00+08:00
tags:
  - reference
  - figma-bridge
  - task-checklist
  - api-design
type: reference
related:
  - "[[figma-bridge/docs/principles]]"
  - "[[figma-bridge/docs/reference/figma-professional-practice]]"
  - "[[figma-bridge/docs/specs/tool-surface]]"
  - "[[figma-bridge/docs/reference/figma-plugin-api]]"
---

# Figma Task Checklist

> This doc obeys [[figma-bridge/docs/principles|the principles]]. It is the
> requirements input for the tool-surface design. It records what a user or an agent tries to do.
> It records the **noob** way and the **pro** way to do it, per
> [[figma-bridge/docs/reference/figma-professional-practice|professional practice]]. It records how
> each task maps to the Figma Plugin API (principle 10 honesty). Every task here is achievable.
> If the Figma Plugin API cannot do a task, the bridge cannot do it, so this doc excludes it.
>
> Real end-to-end jobs composed the tasks and tested the coverage. The jobs were a dashboard with
> a design system, a publishable component library, and audit-and-normalize. The core is
> composable. The plugin layer correctly owns the higher-order orchestration (principle 14). That
> orchestration covers planning, audit deltas and reports.

## How to read it

- ✅ **full**: a real `figma.*` API does it → tool layer. (Name→id / alias resolution layered on top is still ✅.)
- 🟡 **partial**: the API gives the data, but the agent or the plugin layer computes the verdict → the plugin layer (principle 14). The verdict covers audits, contrast, layout inference and orchestration.
- 🟠 **fallback**: only via an undocumented / feature-detected / awkward path → expose gated + degrade.

## Summary

This doc holds 89 tasks: 65 ✅ full · 21 🟡 partial · 3 🟠 fallback. These counts and the lists below come from the per-task badges. The honest tool surface ≈ the ✅ set + one generic `batch`. Many ✅ tasks are N-call loops. In the 🟡 set, the plugin layer reasons over read tools.

## 🟠 Fallback-only — expose gated / feature-detected
- Find all nodes using a given style or variable (reverse lookup): `no index API; full-doc findAll checking node.fillStyleId/effectStyleId/textStyleId or node.boundVariables == id` *(_needs-agent-logic (no reverse-consumer query, brute-force scan)_)*
- Give a component an open slot for arbitrary content: `component.createSlot(childName); addComponentProperty(..., SLOT)` *(_feature-detect_)*
- Expose a nested component's property on the parent: `instance.isExposedInstance / instance.exposedInstances (state only; no clean forward-property call)` *(_needs-agent-logic_)*

## 🟡 Skill-layer (partial) — API gives data, the skill computes (principle 14)
- See everything about a node (human view): needs-agent-logic (shape/compact YAML + bound-vs-literal)
- Read a node's exact values to modify and write back: needs-agent-logic (expression grammar round-trip, figma.mixed for ranges)
- Understand a big frame without overflowing context: needs-agent-logic (no native depth cap, the agent walks levels & paginates)
- Map the layout rules of a screen (how it flows): needs-agent-logic (assemble per-child sizing narrative)
- Find nodes by name (e.g. all 'Avatar'): needs-agent-logic (regex/match-mode in callback)
- Find hard-coded values that should be tokens: needs-agent-logic (enumerate fields, judge unbound)
- Find off-system / off-palette colors: needs-agent-logic (aggregate distinct + match against tokens)
- Find detached instances (drift from the system): needs-agent-logic (no first-class detached-mimic flag, heuristic)
- Audit absolute-positioning anti-pattern: needs-agent-logic (judge anti-pattern)
- Check text/background contrast for accessibility: needs-agent-logic (compute WCAG contrast ratio, pair fg/bg)
- Find variant explosion in a component set: needs-agent-logic (count permutations, warn on the explosion)
- Group several nodes into an auto-layout container: needs-agent-logic to infer gap/padding/sizing from positions
- Convert an absolutely-positioned layout to auto-layout: needs-agent-logic to infer gap/padding/order
- Promote a repeated pattern into a component and swap duplicates: needs-agent-logic
- Migrate all instances of ComponentA to ComponentB: needs-agent-logic
- Switch a variant while keeping text/color overrides: needs-agent-logic
- Copy one instance's overrides onto many siblings: needs-agent-logic
- Build a 3-tier token architecture (primitive->semantic): the agent orchestrates tiers/aliases. Hide-primitives is a real property
- Plan tokens for code export (DTCG / Tokens Studio): the agent maps names and renders DTCG. Instance member: check it in the Figma plugin's sandbox
- Extract repeated ad-hoc literals into tokens and re-bind in bulk: needs-agent-logic
- Deliver CSS/specs + token names that match auto-layout: the agent maps CSS to token names

## The checklist

### 1. Read & Inspect a Node

- ✅ **See what is currently selected on the canvas**: `figma.currentPage.selection (id/name/type per node)`
  - Noob: ask the user to describe or export a picture. Pro: get_selection returns ids + names + types. Need: get_selection with compact ids/names/types.
- ✅ **Read what the user is currently looking at (page + selection + context)**: `figma.currentPage + figma.currentPage.selection + figma.viewport`
  - Noob: ask the user to explain the screen. Pro: read_my_design / inspect of the current page + selection in one call. Need: current-page + selection context read.
- 🟡 **See everything about a node (human view)**: `getNodeByIdAsync + node props + boundVariables + fillStyleId/effectStyleId` *(_needs-agent-logic (shape/compact YAML + bound-vs-literal)_)*
  - Noob: dump the full node JSON with every property. Pro: compact inspect of key props + token-bound vs literal. Need: inspect (human YAML), compact, binding-aware.
- 🟡 **Read a node's exact values to modify and write back**: `getNodeByIdAsync + full node property reads; boundVariables/styleId for bindings` *(_needs-agent-logic (expression grammar round-trip, figma.mixed for ranges)_)*
  - Noob: screenshot it, eyeball values, retype literals. Pro: get_node in lossless edit format, round-trip the expression grammar. Need: get_node edit format, round-trip fidelity, single expression grammar.
- ✅ **Read many nodes at once efficiently**: `getNodeByIdAsync per id (batch in agent); findAll for subtree` *(_async (per-id lookups)_)*
  - Noob: loop one get_node per id. Pro: get_nodes batch read in view format. Need: get_nodes as an id-list primitive, compact output.
- ✅ **Visually check what a node looks like**: `node.exportAsync({format,constraint scale})` *(_async_)*
  - Noob: describe from properties, guess appearance. Pro: export_node_as_image at low scale for a quick visual check. Need: export as a render-to-see read path, scale-controlled.
- ✅ **Read/write agent metadata on a node**: `node.setPluginData/getPluginData + setSharedPluginData/getSharedPluginData` *(_shared needs a namespace_)*
  - Noob: track state in its own memory only. Pro: persist markers on the node in the Figma plugin's data. Need: read/write the Figma plugin's data, plus the shared namespaced data.

### 2. Navigate Document, Pages & Selection

- ✅ **Read high-level document info**: `figma.root.name + figma.root.children + figma.currentPage.selection`
  - Noob: read the root node fully. Pro: get_document_info returns name, pages and the current selection summary. Need: get_document_info as a cheap orientation read.
- ✅ **List all pages in the document**: `figma.root.children (id/name) + compare to figma.currentPage.id`
  - Noob: ask the user which pages exist. Pro: list_pages returns names + ids + a current-page marker. Need: list_pages with a current-page marker.
- ✅ **Read an overview of a whole page (top-level frames)**: `page.children (top-level only) or page.findChildren(); other pages via figma.root.children[n].children` *(_async (may need loadAllPagesAsync for non-current page deep reads)_)*
  - Noob: read every node on the page. Pro: list the page frames, then drill selectively. Need: get_page_frames / top-level-only listing, plus get_page_nodes by page id (no switch).
- ✅ **Focus/scroll canvas to a node and/or set selection**: `figma.viewport.scrollAndZoomIntoView([node]) + figma.currentPage.selection = [...]`
  - Noob: describe the location in words. Pro: set_focus / set_selection drive the viewport + selection. Need: set_focus + set_selection navigation.
- ✅ **Switch to / create another page**: `figma.currentPage = page (settable) + figma.createPage()`
  - Noob: ask the user to click the page tab. Pro: set_current_page by id/name, plus create_page. Need: set_current_page, create_page.
- ✅ **Connect to the Figma session / check a live channel**: `connect / status (MCP session)` *(_the prerequisite for every read/write_)*
  - Noob: start to issue commands blind. Pro: connect + status check a paired live session first. Need: connect/join-channel + status handshake.
- ✅ **Duplicate a page (backup or variant)**: `page.clone()`
  - Noob: edit destructively in place. Pro: clone the page as a backup before bulk edits. Need: duplicate a page tree.

### 3. Comprehend Large / Deep Trees

- 🟡 **Understand a big frame without overflowing context**: `node.children / findChildren(cb) with custom predicate` *(_needs-agent-logic (no native depth cap, the agent walks levels & paginates)_)*
  - Noob: read the full subtree JSON, overflow the context. Pro: shallow-first view of top levels/types/names, drill on demand. Need: depth-limited / progressive inspect, per-call breadth control.
- 🟡 **Map the layout rules of a screen (how it flows)**: `frame.layoutMode/primaryAxis*/counterAxis*/padding*/itemSpacing + child layoutAlign/layoutGrow/layoutSizing*` *(_needs-agent-logic (assemble per-child sizing narrative)_)*
  - Noob: infer the flow from the x/y of the children. Pro: read layoutMode, sizing (hug/fill/fixed), padding, gap and align per frame. Need: inspect_page_layout with auto-layout props + per-child sizing + alignment in one read.

### 4. Find / Search Nodes

- ✅ **Find all text nodes / inventory copy in a screen**: `node.findAll(n => n.type==='TEXT') -> id + characters` *(_async (loadFontAsync not needed for read)_)*
  - Noob: walk the whole tree by hand and filter by type. Pro: scoped scan_text_nodes returns id + characters compactly. Need: scan_text_nodes with strings + ids, scoped, no full payloads.
- 🟡 **Find nodes by name (e.g. all 'Avatar')**: `node.findAll(cb) / findChildren(cb) with agent-supplied name/regex predicate` *(_needs-agent-logic (regex/match-mode in callback)_)*
  - Noob: read the tree, grep the names client-side. Pro: search by name/regex scoped to a subtree, ids only. Need: search/find_children by name with scope + match mode.
- ✅ **Find nodes of several types in one pass**: `node.findAll(n => typeSet.has(n.type))`
  - Noob: multiple full-tree passes per type. Pro: scan_nodes_by_types with a type set, scoped. Need: type-set finder, scoped, batched.
- ✅ **Find every instance of a given component**: `component.getInstancesAsync() (or instance.mainComponent match in findAll)` *(_async_)*
  - Noob: scan all INSTANCE nodes, then compare names. Pro: search by mainComponent id / component key. Need: search instances by mainComponent id / component key.
- 🟠 **Find all nodes using a given style or variable (reverse lookup)**: `no index API; full-doc findAll checking node.fillStyleId/effectStyleId/textStyleId or node.boundVariables == id` *(_needs-agent-logic (no reverse-consumer query, brute-force scan)_)*
  - Noob: read every node and compare ids by hand. Pro: search the consumers of a styleId / variableId. Need: reverse lookup of the nodes bound to a given style/variable id.

### 5. Read the Design System (Components, Styles, Tokens)

- ✅ **Find existing components before building**: `figma.getLocalComponentsAsync / findAll COMPONENT/COMPONENT_SET + componentPropertyDefinitions` *(_async_)*
  - Noob: build fresh shapes, ignore the library. Pro: get_local_components to reuse instead of redraw. Need: get_local_components returns components/sets with keys, names and variant props.
- ✅ **See all local paint/text/effect styles**: `figma.getLocalPaintStylesAsync / getLocalTextStylesAsync / getLocalEffectStylesAsync / getLocalGridStylesAsync` *(_async_)*
  - Noob: read a styled node and reverse-engineer the style. Pro: get_local_styles lists styles by category with ids + resolved values. Need: get_local_styles with an id + type filter, resolved expression values.
- ✅ **See all variable collections, modes, and tokens**: `figma.variables.getLocalVariableCollectionsAsync + getLocalVariablesAsync; collection.modes; variable.valuesByMode` *(_async (alias chains resolved via getVariableByIdAsync)_)*
  - Noob: guess token names from hardcoded values. Pro: enumerate collections, modes and variables with tiers/aliases. Need: get_local_variables, collection-grouped, mode-resolved, with alias chains and scopes.
- ✅ **Understand a component's variant axes and property types**: `component.componentPropertyDefinitions (VARIANT/BOOLEAN/TEXT/INSTANCE_SWAP + defaultValue + preferredValues) + variantProperties`
  - Noob: open each variant and diff them visually. Pro: get_component_properties returns variant/boolean/text/instance-swap + defaults. Need: read all 4 property types + defaults + preferred values.
- ✅ **Map token tier architecture (primitive->semantic->component)**: `variable.valuesByMode (VariableAlias{id}) + getVariableByIdAsync to follow chain + variableCollectionId for source` *(_async + needs-agent-logic (walk alias chain)_)*
  - Noob: treat all variables as flat names. Pro: follow alias chains across collections to see the tiering. Need: a variable read that reports alias resolution + source collection.
- ✅ **Know which fonts are available before editing text**: `figma.listAvailableFontsAsync()` *(_async_)*
  - Noob: set a font name and hope it loads. Pro: list_fonts to check before binding. Need: list_fonts returns loadable families/styles.

### 6. Check Binding (Token vs Literal) & Overrides

- ✅ **Check if a value is token-bound or a hardcoded literal**: `node.boundVariables + node.fillStyleId/effectStyleId/textStyleId alongside resolved fills/effects`
  - Noob: read the resolved value, assume it is fine. Pro: inspect bound-vs-hardcoded, report the token name + tier. Need: reads report boundVariables + styleId alongside the resolved value.
- ✅ **Check what a padding/gap/radius/stroke number is bound to**: `node.boundVariables (keys for paddingLeft, itemSpacing, topLeftRadius, strokeWeight, etc.)`
  - Noob: read the px number only. Pro: check whether layout numbers bind to a spacing-scale variable. Need: reads report boundVariables for layout numbers, not only color.
- ✅ **See current overrides on an instance**: `instance.overrides + instance.componentProperties`
  - Noob: compare the instance against the main component by hand. Pro: get_instance_overrides + current component-property values. Need: read instance overrides + component-property values.
- ✅ **Resolve a variable's value in a specific mode**: `variable.valuesByMode[modeId] + getVariableByIdAsync to resolve aliases` *(_async + needs-agent-logic (alias resolution)_)*
  - Noob: read whatever value the current frame shows. Pro: read a variable's per-mode values + resolved alias. Need: variable values across modes with alias resolution.

### 7. Audit / QA

- 🟡 **Find hard-coded values that should be tokens**: `findAll + node.boundVariables / styleId checks per fill/number field` *(_needs-agent-logic (enumerate fields, judge unbound)_)*
  - Noob: spot-check a few nodes visually. Pro: scan the subtree for fills/numbers with no variable/style binding. Need: an audit read that enumerates unbound (literal) color/spacing values.
- 🟡 **Find off-system / off-palette colors**: `findAll fills + figma.getSelectionColors; cross-ref against getLocalVariablesAsync palette` *(_needs-agent-logic (aggregate distinct + match against tokens)_)*
  - Noob: trust that the colors look on-brand. Pro: list distinct fill values, warn on the ones that match no token. Need: aggregate distinct colors + cross-ref against the variable palette.
- 🟡 **Find detached instances (drift from the system)**: `node.type==='INSTANCE' vs FRAME look-alikes; node.detachedInfo when present` *(_needs-agent-logic (no first-class detached-mimic flag, heuristic)_)*
  - Noob: eyeball which cards look slightly different. Pro: scan for frames that mimic components but are not instances. Need: reads that distinguish INSTANCE from a detached look-alike.
- 🟡 **Audit absolute-positioning anti-pattern**: `node.layoutPositioning (AUTO/ABSOLUTE) + parent.layoutMode` *(_needs-agent-logic (judge anti-pattern)_)*
  - Noob: does not notice that everything is x/y pinned. Pro: find auto-layout children with manual x/y, or non-auto containers. Need: reads report layoutPositioning (AUTO vs ABSOLUTE) + parent layoutMode.
- 🟡 **Check text/background contrast for accessibility**: `resolved fills on text + background node fills (read raw RGB); figma.getSelectionColors aids` *(_needs-agent-logic (compute WCAG contrast ratio, pair fg/bg)_)*
  - Noob: assume the contrast is fine. Pro: read resolved fg + bg colors, compute the contrast ratio. Need: reads return pairable resolved foreground/background colors.
- 🟡 **Find variant explosion in a component set**: `componentSet.componentPropertyDefinitions (VARIANT options) / children count` *(_needs-agent-logic (count permutations, warn on the explosion)_)*
  - Noob: does not count permutations. Pro: read the variant axes, warn on a size×type×state explosion. Need: component reads report variant-permutation counts.

### 8. Create & Build Nodes

- ✅ **Add a new node inside an existing frame**: `figma.createFrame()/createRectangle()/createText() etc. + parent.insertChild(index, node) / appendChild(node)` *(_auto-layout reflows automatically on append_)*
  - Noob: create at canvas coords, then drag into the frame. Pro: create_node with parentId + index, appended into the auto-layout flow. Need: create_node accepts parentId + index, respects the parent layoutMode.
- ✅ **Build a content section / form with stacked children evenly spaced**: `createFrame + frame.layoutMode='VERTICAL' + itemSpacing + paddingTop/Right/Bottom/Left + counterAxisSizingMode/primaryAxisSizingMode='AUTO'; gap bindable via setBoundVariable('itemSpacing', var)` *(_multiple property sets, not one API call_)*
  - Noob: absolutely place nodes with manual y-gaps. Pro: vertical auto-layout frame, gap from a spacing token, hug height. Need: set layoutMode + itemSpacing + padding in one call, with a bindable gap.
- ✅ **Build a full screen or nested section tree in one shot**: `per-node create* + appendChild + per-frame layoutMode/sizing + layoutSizingHorizontal='FILL'` *(_N calls + ordering: set FILL after appendChild_)*
  - Noob: one big frame, child frames pinned at absolute x/y/w/h. Pro: nested auto-layout tree, fill-width sections, fixed header/footer hug. Need: create_tree builds nested auto-layout in one call, per-section layoutMode + sizing.
- ✅ **Build a button that hugs its label with padding**: `createFrame + layoutMode + counterAxisSizingMode='AUTO'/layoutSizingHorizontal='HUG' + paddingLeft/Right/Top/Bottom + primaryAxisAlignItems/counterAxisAlignItems='CENTER'`
  - Noob: fixed-width rect + centered text overlay at absolute coords. Pro: auto-layout frame, width=Hug, per-side padding, centered align. Need: layoutMode + padding + axis-align in one call, with Hug as the default.
- ✅ **Build a card (image, title, price, button)**: `createFrame tree + ImagePaint (createImageAsync) + setBoundVariable for fills/cornerRadius/padding (or literal fills/cornerRadius)` *(_image fill is async, token binding optional_)*
  - Noob: frame with each element pinned, hard-coded colors/sizes. Pro: auto-layout card, fill-width children, token fills/radius/padding. Need: auto-layout tree + variable-bound fills/radius/padding.
- ✅ **Build a list/grid of N rows or cards**: `createFrame + layoutWrap='WRAP' + itemSpacing + counterAxisSpacing + node.clone()/createInstance per item; grid via gridRowCount/gridColumnCount/appendChildAt` *(_per-item loop, no batch clone API_)*
  - Noob: copy-paste a row N times, bump each y. Pro: auto-layout list/grid (wrap), gap tokens, Fill/Fixed children. Need: batch instance/clone into auto-layout, plus wrap layoutMode + per-axis gap.
- ✅ **Add a vector icon**: `figma.createNodeFromSvg` *(_or instance-swap for an icon slot_)*
  - Noob: draw rects/lines that approximate the glyph. Pro: import the SVG as a vector, place it as an instance-swap slot. Need: create_from_svg, plus instance-swap for an icon slot.
- ✅ **Add a floating badge/overlay over a card corner**: `node.layoutPositioning='ABSOLUTE' + node.constraints` *(_set layoutPositioning AFTER appendChild_)*
  - Noob: absolute child in an auto-layout parent, so it shifts the flow. Pro: set the child ABSOLUTE with constraints. It ignores the layout. Need: per-child ABSOLUTE opt-out + constraints.

### 9. Edit, Restyle & Bulk-Edit Existing Nodes

- ✅ **Change a single label's text**: `figma.loadFontAsync(node.fontName) then node.characters='...'; textAutoResize='WIDTH_AND_HEIGHT' for hug` *(_loadFontAsync must resolve first_)*
  - Noob: retype the string, then resize the box to fit. Pro: set_text_content. The box hugs via auto-layout. Need: set_text_content (loadFont first), plus Hug so no manual resize.
- ✅ **Update many labels across a screen**: `node.findAll(n=>n.type==='TEXT') then per-node loadFontAsync + characters=` *(_no batch text API, per-node loop_)*
  - Noob: edit each text node one at a time. Pro: scan_text_nodes, then set_multiple_text_contents (id-keyed map). Need: scoped scan + batch text set.
- ✅ **Change a node's fill to a semantic color token**: `figma.variables.getLocalVariablesAsync (resolve by name) + node.setBoundVariable('fills'/paint, variable) / setBoundVariableForPaint; literal via node.fills` *(_name->id resolution is agent logic, async_)*
  - Noob: set a hard-coded hex literal. Pro: bind the fill to a semantic color variable by name. Need: set_fills / bind_variable, with var(name) binding and a literal as the exception.
- ✅ **Set stroke/border and corner radius (token-bound)**: `node.strokes + strokeWeight + strokeAlign; cornerRadius/topLeftRadius...; setBoundVariable for strokeWeight/cornerRadius + setBoundVariableForPaint for stroke color`
  - Noob: hard-coded stroke color/weight + literal radius. Pro: bind stroke color + weight + radius to Number/color tokens. Need: set_strokes + set_corner_radius, variable-bindable.
- ✅ **Apply a shared effect (shadow/blur) to many nodes**: `node.setEffectStyleIdAsync(id) (or effectStyleId=id) per node; resolve via getLocalEffectStylesAsync` *(_per-node loop, async setter_)*
  - Noob: set the same effect literals per node. Pro: apply a named effect style by id across nodes. Need: set_effects / apply_style by effectStyleId, batched.
- ✅ **Make an element fill width / resize an icon**: `node.layoutSizingHorizontal/Vertical='FILL'|'HUG'|'FIXED' + minWidth/maxWidth/minHeight/maxHeight; node.resize(w,h)` *(_set FILL after appendChild to AL parent_)*
  - Noob: set an explicit width to the parent inner width, drag the handles. Pro: set_layout_sizing per axis, plus resize_node or a size bound to a token. Need: set_layout_sizing HUG|FILL|FIXED + min/max, plus resize_node.
- ✅ **Make a layout adapt to a wider screen**: `layoutSizing FILL + min/maxWidth/Height + layoutWrap (parent resize cascades)` *(_the agent picks the responsive values_)*
  - Noob: widen every frame and child by hand. Pro: Fill children + min/max clamps + wrap. One parent resize cascades. Need: per-axis sizing with min/max, and a parent resize that re-solves the children.
- ✅ **Recolor / re-space everything to a new brand**: `variable.setValueForMode(modeId,value) (one edit cascades to all consumers); or per-node setBoundVariable re-bind loop` *(_a single-token edit is clean. A bulk re-bind is N calls_)*
  - Noob: set hex/px on each node across the page. Pro: change the semantic token value once, or batch re-bind to the token. Need: update_variables value per mode, plus bulk re-bind read+write.
- ✅ **Remove many stray nodes**: `node.findAll(by type) then node.remove() per node` *(_no batch delete API, per-node loop_)*
  - Noob: select and remove one node at a time. Pro: scan by type, then delete_multiple_nodes. Need: scan_nodes_by_types + delete batch.
- ✅ **Set basic node properties (name, lock, visible, opacity, blend, rotation)**: `node.name / locked / visible / opacity / blendMode / rotation`
  - Noob: fake them (lighter hex, remove to hide, redraw rotated) or leave 'Frame 42'. Pro: set the real properties, name them semantically. Opacity/blend are token-bindable. Need: set name/locked/visible/opacity/blendMode/rotation.
- ✅ **Fill a node with an image (URL or bytes)**: `figma.createImageAsync(url) / createImage(bytes) -> ImagePaint` *(_async, a URL needs network_)*
  - Noob: place a colored rect as a placeholder. Pro: create an Image and set an ImagePaint. Need: image fill from url/bytes.

### 10. Restructure (Reparent, Reorder, Group, Convert)

- ✅ **Move a node into a different frame**: `parent.insertChild(index, node) / appendChild(node)` *(_the auto-layout parent re-flows automatically_)*
  - Noob: cut and paste, re-set the absolute coords. Pro: reparent_node into the target's auto-layout at an index. Need: reparent_node(parentId,index). It re-flows under the new parent.
- ✅ **Reorder children of a stack**: `parent.insertChild(index, node)` *(_x/y on an auto-layout child no-ops_)*
  - Noob: drag layers / re-nudge positions. Pro: reorder_children by index. Need: reorder_children with explicit ordering. An x/y write on an AL child no-ops + warns.
- 🟡 **Group several nodes into an auto-layout container**: `figma.group(nodes,parent) or createFrame+appendChild, then frame.layoutMode='VERTICAL'/'HORIZONTAL'` *(_needs-agent-logic to infer gap/padding/sizing from positions_)*
  - Noob: plain group, keeps absolute positions. Pro: wrap them in an auto-layout frame so they flow with rules. Need: a wrap-in-auto-layout op that preserves the children and applies layoutMode.
- 🟡 **Convert an absolutely-positioned layout to auto-layout**: `frame.layoutMode='VERTICAL'/'HORIZONTAL' (adopts existing children) + itemSpacing/padding*/layoutSizing* follow-ups computed from child x/y/width/height` *(_needs-agent-logic to infer gap/padding/order_)*
  - Noob: leave it as it is, keep nudging on every change. Pro: set the parent layoutMode, infer gap/padding from positions, set child sizing. Need: set_layout_mode that adopts existing children, plus sizing+padding+gap follow-ups.
- ✅ **Duplicate a card/element to create several similar ones**: `node.clone() + insertChild; or component.createInstance() + instance.setProperties() (override without detach)` *(_per-copy loop, no count param in the API_)*
  - Noob: copy-paste, then hand-edit each copy. Pro: clone (or instance) into auto-layout, override only what differs. Need: clone_node with parent/index + count, plus instance overrides without detach.
- ✅ **Combine shapes with a boolean op**: `figma.union/subtract/intersect/exclude`
  - Noob: remove or overlap shapes by hand. Pro: union/subtract/intersect/exclude into a boolean node. Need: boolean op on existing nodes.
- ✅ **Flatten a selection to a single vector**: `figma.flatten(nodes, parent?)`
  - Noob: leave the shapes overlapping. Pro: flatten to one vector (icon prep). Need: flatten nodes.

### 11. Componentize & Use Instances

- ✅ **Convert a designed frame into a reusable component**: `figma.createComponentFromNode(node); component.name; component.description/descriptionMarkdown`
  - Noob: leave it as a frame, copy-paste it everywhere. Pro: create_component, slash-named (Button/Primary), single source of truth. Need: create_component from a node, with name + description.
- 🟡 **Promote a repeated pattern into a component and swap duplicates**: `figma.createComponentFromNode + node.findAll (find similar) + instance.swapComponent` *(_needs-agent-logic_)*
  - Noob: keep duplicating the raw shapes. Pro: componentize once, swap_component duplicates to instances. Need: create_component + find similar + swap_component to instances.
- ✅ **Combine states (default/hover/pressed/disabled) into one component**: `figma.combineAsVariants(nodes, parent); slash-named State property` *(_needs-agent-logic_)*
  - Noob: draw separate frames side by side. Pro: combine_variants with a single State property axis. Need: combine_variants in one call, plus derive the variant prop from node names.
- ✅ **Encode orthogonal axes (Type, Size, State) as separate properties**: `figma.combineAsVariants with multi-key 'Type=,Size=,State=' names; component.variantProperties` *(_needs-agent-logic_)*
  - Noob: one combined value like PrimaryLargeHover. Pro: three independent named variant properties that mix-and-match. Need: define multiple named variant props, and warn on combined-axis naming.
- ✅ **Add boolean / text / instance-swap component properties**: `component.addComponentProperty(name, BOOLEAN|TEXT|INSTANCE_SWAP, default); editComponentProperty; deleteComponentProperty`
  - Noob: a separate variant per icon, and tell the consumer to detach + retype. Pro: boolean->layer visible, text->characters, instance-swap with a preferred set. Need: update_component adds property types with defaults + preferred values.
- ✅ **Place a configured instance without breaking inheritance**: `component.createInstance(); instance.setProperties(props); importComponentByKeyAsync(key)` *(_async_)*
  - Noob: copy-paste a styled frame, or detach then hand-edit. Pro: create_component_instance, then set_instance_properties (all 4 types). Need: create an instance by key/id, plus set_instance_properties in one call, never auto-detach.
- 🟡 **Migrate all instances of ComponentA to ComponentB**: `component.getInstancesAsync() + instance.swapComponent(component) per instance` *(_needs-agent-logic_)*
  - Noob: remove and redraw each instance. Pro: swap_component across the page preserves compatible overrides. Need: swap_component (remote-capable), batch, report mismatches.
- 🟡 **Switch a variant while keeping text/color overrides**: `instance.setProperties({variantProp}); instance.overrides (read) to verify survival` *(_needs-agent-logic_)*
  - Noob: rebuild the instance from the new variant. Pro: change the variant property. Compatible overrides survive. Need: a variant switch that preserves + reports the surviving overrides.
- 🟡 **Copy one instance's overrides onto many siblings**: `instance.overrides (read-only) + replay via instance.setProperties / swapComponent on targets` *(_needs-agent-logic_)*
  - Noob: re-type the same overrides on each. Pro: get_instance_overrides, then set them on multiple targets atomically. Need: extract the overrides from the source, apply them to many targets.
- 🟠 **Give a component an open slot for arbitrary content**: `component.createSlot(childName); addComponentProperty(..., SLOT)` *(_feature-detect_)*
  - Noob: leave an empty frame, hope consumers fill it. Pro: make_slot with min/max + restrictions, graceful fallback. Need: the make_slot lifecycle. Add component properties BEFORE slots. Degrade if the API is absent.
- 🟠 **Expose a nested component's property on the parent**: `instance.isExposedInstance / instance.exposedInstances (state only; no clean forward-property call)` *(_needs-agent-logic_)*
  - Noob: the consumer drills into the nested instance to configure it. Pro: expose/forward the nested property to the parent instance. Need: expose nested instance properties to the parent.
- ✅ **Detach a single instance deliberately**: `instance.detachInstance(); instance.resetOverrides()/removeOverrides()`
  - Noob: detach everything to be safe. Pro: detach_instance only that one, as a last resort. Need: detach_instance / reset_instance as an explicit opt-out, and warn.
- ✅ **Set/edit a component (or set) description**: `component.description / descriptionMarkdown`
  - Noob: leave it blank. Pro: write a description so the asset-panel catalog documents the usage. Need: set a description on an existing component(-set).

### 12. Tokens, Variables & Styles Authoring

- ✅ **Bind a fill / padding / gap / radius to a token**: `node.setBoundVariable(field, variable) for scalar layout numbers; figma.variables.setBoundVariableForPaint for color` *(_feature-detect_)*
  - Noob: set raw hex or px. Pro: bind to a semantic color or Number variable by name. Need: bind_variable with a paint path for color and a scalar path for layout numbers.
- 🟡 **Build a 3-tier token architecture (primitive->semantic)**: `createVariableCollection + createVariableAlias + variable.hiddenFromPublishing` *(_the agent orchestrates tiers/aliases. Hide-primitives is a real property_)*
  - Noob: one flat list of named colors, or hex literals. Pro: separate collections, semantic aliases primitive, hide primitives. Need: create_variables with collections + variables + aliasing, plus a per-collection publish/hide scope.
- ✅ **Add light/dark (and density/brand) modes**: `collection.addMode(name) + variable.setValueForMode(modeId,value) + node.setExplicitVariableModeForCollection` *(_async, instance member_)*
  - Noob: duplicate the whole file per mode. Pro: parallel mode value sets on the same token names, and set the frame mode. Need: create modes, set per-mode values atomically, bind the frame mode.
- ✅ **Build a spacing/number scale with scopes**: `createVariable(...,FLOAT) + variable.scopes=[GAP,CORNER_RADIUS,...]` *(_scopes is a real read-write property_)*
  - Noob: hard-code 8/12/16 px everywhere, and the token is offered everywhere. Pro: Number variables on a scale, set scopes (GAP, CORNER_RADIUS...). Need: create Number variables, set variable scopes on create.
- 🟡 **Plan tokens for code export (DTCG / Tokens Studio)**: `variable.codeSyntax + setVariableCodeSyntax(platform,value)` *(_the agent maps names and renders DTCG. Instance member: check it in the Figma plugin's sandbox_)*
  - Noob: no code-syntax, and names diverge from engineering. Pro: set code-syntax / export name fields so engineering shares the names. Need: per-variable code-syntax / export name fields.
- 🟡 **Extract repeated ad-hoc literals into tokens and re-bind in bulk**: `node.findAll/boundVariables (audit) + createVariable + setBoundVariable/setBoundVariableForPaint per node` *(_needs-agent-logic_)*
  - Noob: leave the literals, fix them by hand one by one. Pro: scan for literals, create tokens, bulk re-bind. Need: an audit read of literals + create_variables + bulk bind_variable.
- ✅ **Create + apply paint/text/effect/grid styles (type ramp, gradient, shadow)**: `createPaintStyle/createTextStyle/createEffectStyle/createGridStyle + setFillStyleIdAsync/setEffectStyleIdAsync/textStyleId/setGridStyleIdAsync` *(_async_)*
  - Noob: set raw font/color/effect values per node. Pro: create a style, apply it by id. Styles cover what variables cannot reach. Need: create_styles + apply_style by id, plus clear variable-vs-style routing.
- ✅ **Switch a frame/page to a variable mode (e.g. dark)**: `node.setExplicitVariableModeForCollection(collection, modeId)`
  - Noob: duplicate the screen for a dark version. Pro: set the frame's explicit mode so every descendant cascades. Need: apply a collection mode to a node/frame.

### 13. Prototyping & Dev Handoff

- ✅ **Read prototype flow / reactions on a node**: `node.reactions`
  - Noob: ignore the interactions entirely. Pro: get_reactions reads triggers, actions and destinations. Need: get_reactions reads the interaction wiring.
- ✅ **Wire a button to navigate, and copy interactions to many nodes**: `node.setReactionsAsync(reactions); node.reactions to read+replay on siblings` *(_async_)*
  - Noob: no interaction, or re-wire each node by hand. Pro: set a reaction on a node. Read the reactions, apply them to siblings in batch. Need: set_reactions (validated Reaction shape), round-trip clean.
- ✅ **Annotate a node with spec notes for engineers**: `node.annotations (read/write); figma.annotations.* (categories)` *(_feature-detect_)*
  - Noob: leave a text label floating near it. Pro: set_annotation attached to the node, plus batch set_multiple_annotations. Need: read/write annotations on nodes, batched.
- ✅ **Export assets at 1x/2x PNG + SVG with persistent presets**: `node.exportSettings (read-write, persistent) + node.exportAsync(settings)` *(_async_)*
  - Noob: a one-off manual export, inconsistent scales. Pro: persistent export settings per node + export. Need: set persistent export settings (format+scale list), then export.
- 🟡 **Deliver CSS/specs + token names that match auto-layout**: `node.getCSSAsync() + variable.codeSyntax` *(_the agent maps CSS to token names_)*
  - Noob: absolute frames -> wrong flex/grid CSS, deliver raw hex/px. Pro: auto-layout structure + bound token names + code-syntax reported. Need: reads that report layoutMode/sizing/padding/gap + the bound token name + code-syntax.

## Notes

- Many ✅ build/edit tasks are N-call loops: batch text, bulk delete, multi-restyle. They are feasible, but no batch API exists, so the tool surface needs a generic multi-target `batch` wrapper.
- Ordering constraints are load-bearing. Set `FILL`/`ABSOLUTE` only AFTER appendChild to an auto-layout parent. `loadFontAsync` must resolve before any text write.
- **Reference gap (pending):** `variable.codeSyntax`/`setVariableCodeSyntax`, `collection.addMode`/`removeMode`/`renameMode`, `variable.scopes` and `variable.hiddenFromPublishing` are absent from `figma-plugin-api.md`. We checked these against the official Figma Plugin API (2026-06-23). The 2026-03-22 introspection under-captured instance members. Add them there.
- **Excluded:** Diagram a flow with connectors between frames, Leave a file comment, Draw measurement / redline overlays. The Figma Plugin API cannot do these tasks. They are out of scope. Also excluded: library publish (UI/REST only), real chart-from-data (no charting API), and programmatic undo/rollback (only `commitUndo` checkpoints, no multi-step rollback).
