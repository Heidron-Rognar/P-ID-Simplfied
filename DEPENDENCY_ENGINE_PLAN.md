# ECF --- Universal Engineering Dependency Engine Plan

**Project:** Engineering Companion Framework (ECF)\
**Module:** Universal Engineering Dependency Engine\
**Document Type:** Architecture and Development Roadmap\
**Status:** Proposed Foundation\
**Priority:** Core Infrastructure

------------------------------------------------------------------------

# 1. Purpose

Develop a universal engineering dependency engine that automatically
manages relationships between engineering properties, inputs, calculated
values, components, and systems.

The objective is to reduce the amount of information users must manually
enter by allowing the application to identify dependencies, determine
which properties are affected by changes, and coordinate future
calculations.

The engine must be independent of HVAC-specific calculation logic.

ECF should allow future engineering modules to register their
properties, dependencies, and calculation functions without requiring
modifications to the core dependency engine.

# 2. Core Philosophy

The user should primarily define:

-   Design conditions.
-   Equipment setpoints.
-   Component specifications.
-   System topology.
-   Operating conditions.
-   Engineering constraints.

The application should manage the relationships between these inputs and
the properties derived from them.

The dependency engine must distinguish between:

**Primary Inputs:** Values supplied or intentionally controlled by the
user.

**Derived Properties:** Values calculated from other properties.

**Reference Properties:** Values retrieved from external engineering
references, databases, or property libraries.

**Constants:** Fixed values used by engineering calculations.

A stored default must not automatically be classified as a constant.

# 3. Core Architecture

The dependency engine consists of five major subsystems.

## 3.1 Property Registry

A centralized system responsible for registering and managing
engineering properties.

Each property should support:

-   Unique identifier.
-   Name and description.
-   Owning component or node.
-   Data type.
-   Engineering unit.
-   Classification.
-   Current value.
-   Default value, where applicable.
-   Validation constraints.
-   Upstream dependencies.
-   Calculation metadata.
-   Assumptions.
-   Source references.
-   Calculation status.

Initial classifications:

-   Input
-   Derived
-   Reference
-   Constant

Initial statuses:

-   Valid
-   Stale
-   Missing
-   Calculating
-   Error
-   Not Applicable

## 3.2 Dependency Graph

A property-level directed graph describing relationships between
engineering properties.

Responsibilities:

-   Register property dependencies.
-   Identify upstream dependencies.
-   Identify downstream dependents.
-   Traverse dependency relationships.
-   Detect circular dependencies.
-   Identify independent calculation branches.
-   Determine calculation ordering.

Dependencies must be established between individual properties, not
merely between entire components.

## 3.3 Change Propagation Engine

Responsible for detecting changes and determining their downstream
effects.

When a property changes:

1.  Validate the new value.
2.  Record the change.
3.  Update the property.
4.  Identify downstream dependents.
5.  Mark affected derived properties as stale.
6.  Preserve unaffected properties.
7.  Notify the calculation scheduler.

The engine must distinguish between recalculation and numerical change.

A property may be recalculated and legitimately retain its previous
numerical value.

## 3.4 Calculation Scheduler

Responsible for coordinating registered calculation functions.

It must:

-   Determine which calculations require execution.
-   Respect dependency ordering.
-   Avoid unnecessary calculations.
-   Handle multiple input changes.
-   Handle calculation failures.
-   Update property statuses.
-   Prevent stale results from being presented as valid.

The scheduler must support future coupled engineering calculations and
iterative solving.

However, full iterative solvers are not required in the initial
implementation.

## 3.5 Validation and Traceability

Every calculation must be traceable.

The system should retain:

-   Calculation identifier.
-   Input property identifiers.
-   Input values used.
-   Output property identifiers.
-   Output values.
-   Formula or calculation model.
-   Engineering units.
-   Assumptions.
-   Reference sources.
-   Execution status.
-   Error information.

The user must be able to inspect how a calculated property was obtained.

# 4. Property Dependency Model

Every derived property must declare its dependencies.

Example:

``` json
{
  "id": "chiller.evaporator.delta_t",
  "name": "Evaporator Temperature Difference",
  "unit": "K",
  "classification": "derived",
  "depends_on": [
    "chiller.actual.chwr",
    "chiller.actual.chws"
  ],
  "calculation_id": "chiller.evaporator.delta_t",
  "status": "stale"
}
```

The dependency engine must not need to understand the engineering
meaning of this property.

It only needs to understand the declared relationships and execution
requirements.

# 5. Future Engineering Property Groups

The following are initial examples for testing and future integration.

They are not requirements to implement the actual engineering
calculations immediately.

## 5.1 Project Conditions

-   Outdoor temperature.
-   Outdoor humidity.
-   Atmospheric pressure.
-   Design conditions.
-   Operating schedules.

## 5.2 Room Properties

-   Room temperature setpoint.
-   Room humidity target.
-   Design cooling load.
-   Room dimensions.
-   Design airflow.

## 5.3 Chiller Properties

-   CHWS setpoint.
-   CHWR target.
-   Actual CHWS.
-   Actual CHWR.
-   Chiller capacity.
-   COP.
-   Evaporator flow.
-   Condenser flow.

## 5.4 Cooling Tower Properties

-   Entering wet-bulb temperature.
-   Approach.
-   Range.
-   Entering-water temperature.
-   Leaving-water temperature.
-   Heat rejection.

## 5.5 Pump Properties

-   Flow.
-   Head.
-   Efficiency.
-   Speed.
-   Pressure rise.
-   Power.

## 5.6 Pipe Properties

-   Nominal diameter.
-   Actual internal diameter.
-   Length.
-   Material.
-   Roughness.
-   Flow.
-   Velocity.
-   Pressure loss.

## 5.7 Fluid Properties

-   Fluid identity.
-   Composition.
-   Density.
-   Dynamic viscosity.
-   Specific heat.
-   Thermal conductivity.
-   Enthalpy.

These groups should be extensible. The engine must not be restricted to
the listed HVAC components.

# 6. Component Integration

The dependency engine must work independently of the visual canvas.

Future components should be able to register their properties and
dependencies through a defined interface.

The canvas should communicate with the engine through application-level
interfaces.

Responsibilities must remain separate:

  System                Responsibility
  --------------------- ---------------------------------------
  Canvas                Visual representation and connections
  Property Registry     Engineering property management
  Dependency Graph      Property relationships
  Change Propagation    Staleness and invalidation
  Scheduler             Calculation execution
  Calculation Modules   Engineering formulas and models
  Inspector             Property viewing and editing

Existing canvas functionality and the endless-canvas requirement must be
preserved.

# 7. Development Roadmap

## Phase 0 --- Repository Inspection and Architecture

-   Inspect existing repository architecture.
-   Identify existing node, port, and property structures.
-   Identify existing state-management mechanisms.
-   Identify reusable components.
-   Define integration boundaries.
-   Document proposed changes.

No unnecessary rewrites.

## Phase 1 --- Property Registry

Implement:

-   Property registration.
-   Property identification.
-   Data types.
-   Engineering units.
-   Classifications.
-   Values.
-   Validation.
-   Property statuses.
-   Metadata.

Verify property creation, retrieval, modification, and validation.

## Phase 2 --- Dependency Graph

Implement:

-   Dependency registration.
-   Upstream traversal.
-   Downstream traversal.
-   Dependency invalidation.
-   Circular dependency detection.
-   Calculation ordering.

Verify independent branches and multiple dependency paths.

## Phase 3 --- Calculation Scheduler

Implement:

-   Calculation registration.
-   Input/output declarations.
-   Calculation execution.
-   Execution ordering.
-   Error handling.
-   Result updates.
-   Calculation traceability.

Use generic demonstration formulas only.

## Phase 4 --- Application Integration

**Status (2027-01-01): ✅ Complete (slices 1–4) — see `docs/phases/phase-4/`.**

Connect the dependency engine to:

-   Existing canvas.
-   Component nodes.
-   Property inspector.
-   Application state.
-   Visual calculation statuses.

The canvas must display changes without containing the dependency
engine's core logic.

## Phase 5 --- Future Engineering Modules

**Status (2027-01-01): In progress — slice 1 landed (vendored CoolProp WASM rank-0 backend + pressurePa input + PsychroLib facade, §80 locks) and slice 2a landed (AbstractState `state()` API + HAPropsSI cross-check, §81 locks) and slice 2b landed (Pressure/Elevation sim-bar fields with ISA mirrors, §82 locks; A49 addenda). Sourcing per A49: import official CoolProp JS/WASM + PsychroLib JS. See `docs/phases/phase-5/`.**

Only after the foundation is stable, introduce separate engineering
modules such as:

-   Fluid properties.
-   Hydraulic calculations.
-   Psychrometrics.
-   Thermal calculations.
-   Equipment performance.
-   System simulation.

These modules must integrate through the established interfaces.

## Phase 6 --- OpenModelica Importation

**Status (2027-01-01): Planned (after Phase 5) — see `docs/phases/phase-6/` and A50.** Long-duration duty studies via Modelica export (the motivating case: one year at full load — which component breaks down first, answered as simulated duty × named per-component life models). The Phase 4 Live sim stays untouched; OpenModelica is the export/study gear, never the live path.

# 8. Initial Demonstration and Verification

Use a generic calculation graph:

A = 10\
B = 5\
C = A + B\
D = C × 2\
E = D - 3

Initial results:

  Property     Value
  ---------- -------
  A               10
  B                5
  C               15
  D               30
  E               27

Change A from 10 to 20.

Expected results:

  Property     Value
  ---------- -------
  A               20
  B                5
  C               25
  D               50
  E               47

The engine must:

-   Invalidate C, D, and E.
-   Recalculate C before D.
-   Recalculate D before E.
-   Preserve B.
-   Report calculation results and statuses.

Additional tests must cover:

-   Missing dependencies.
-   Invalid values.
-   Invalid units.
-   Circular dependencies.
-   Independent branches.
-   Multiple simultaneous changes.
-   Calculation errors.
-   Unchanged numerical results.

# 9. Architectural Restrictions

The initial dependency engine must not become an HVAC calculation
engine.

Do not implement:

-   Detailed room cooling-load calculations.
-   Solar heat-gain calculations.
-   Detailed coil simulations.
-   Full psychrometric workflows.
-   Chiller performance simulations.
-   Cooling tower performance simulations.
-   Full system hydraulic simulations.

Do not hardcode HVAC-specific relationships into the universal engine.

Do not embed dependency logic directly inside canvas components.

Do not silently substitute missing engineering values with assumed
values.

Do not present stale results as valid.

Do not introduce unnecessary dependencies or architectural complexity.

# 10. Engineering Transparency Requirement

Every implementation change must include a report containing:

1.  Files created or modified.
2.  Architecture changes.
3.  Data structures introduced.
4.  Algorithms implemented.
5.  Formulas introduced, if any.
6.  Assumptions introduced.
7.  Tests performed.
8.  Test results.
9.  Known limitations.

All formulas and assumptions must be explicitly disclosed for manual
engineering review.

# 11. Definition of Success

The foundation is successful when ECF can:

-   Register arbitrary engineering properties.
-   Understand property dependencies.
-   Identify downstream effects of changes.
-   Automatically invalidate affected properties.
-   Schedule registered calculations.
-   Detect dependency cycles.
-   Validate property data.
-   Maintain calculation traceability.
-   Operate independently of the visual canvas.
-   Support future engineering disciplines without restructuring its
    core.

**Final architectural principle:**

The dependency engine determines what affects what, when something must
be recalculated, and how calculations are coordinated.

Engineering modules determine how individual engineering properties are
calculated.

The canvas determines how users interact with and visualize the
engineering system.

These responsibilities must remain separate.
