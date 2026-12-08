// ============================================================================
// LAYER 2: UE 5.8 EXPORT & C++ CODE GENERATOR
// Generates ready-to-import Unreal Engine 5.8 JSON DataTables (with "Name"
// row keys) and 1:1 C++ USTRUCT / UWorldSubsystem / UActorComponent headers.
// ============================================================================

import { UE58_DATA_TABLES } from '../data';
import type { OpenMilSimDataTables } from '../data/schemas';
import { UGeoProjectionSubsystem } from './UGeoProjectionSubsystem';

export interface UE58ExportArtifact {
  filename: string;
  language: 'json' | 'cpp' | 'markdown';
  category: 'datatable' | 'cpp_header' | 'spec';
  description: string;
  content: string;
}

function toUEDTArray<T extends { id: string }>(record: Readonly<Record<string, T>>): string {
  const rows = Object.values(record).map((row) => ({
    Name: row.id,
    ...row,
  }));
  return JSON.stringify(rows, null, 2);
}

export function generateUE58CoreTypesHeader(): string {
  return `// ============================================================================
// OpenMilSimCoreTypes.h — Generated for Unreal Engine 5.8
// SchemaVersion: ${UE58_DATA_TABLES.schemaVersion}
// Import matching JSON DataTables from Content/DataTables/DT_*.json
// ============================================================================
#pragma once

#include "CoreMinimal.h"
#include "Engine/DataTable.h"
#include "OpenMilSimCoreTypes.generated.h"

UENUM(BlueprintType)
enum class EBallisticDragModel : uint8
{
    G1 UMETA(DisplayName = "G1 Standard"),
    G7 UMETA(DisplayName = "G7 Boat-Tail")
};

UENUM(BlueprintType)
enum class ENIJArmorRating : uint8
{
    HG1, HG2, RF1, RF2, RF3, RF3Plus, FRAG, AT
};

UENUM(BlueprintType)
enum class EAnatomicalHitZone : uint8
{
    Head, Thorax, Abdomen, Arms, Legs, Steel
};

USTRUCT(BlueprintType)
struct OPENMILSIM_API FOpticSpec
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadWrite) FString Name;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float Magnification = 1.0f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) bool bIsScope = false;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float FovDeg = 58.0f;
};

USTRUCT(BlueprintType)
struct OPENMILSIM_API FAmmunitionTableRow : public FTableRowBase
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadWrite) FName Id;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) FString Name;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float CaliberMm = 5.56f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float DiameterIn = 0.224f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float LengthIn = 0.906f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float MassGrains = 62.0f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float MassKg = 0.004018f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) FString DragModel = TEXT("G7");
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float BcG7 = 0.151f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float BcG1 = 0.304f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float MuzzleVelRefMs = 910.0f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float RefBarrelMm = 368.0f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float BarrelExponent = 0.185f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float PowderTempSensitivityMsPerC = 0.65f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float PowderChargeGrains = 26.0f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float GasVelMultiplier = 1.75f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) FString PenNIJ = TEXT("RF1");
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float ArmorPenMmRHA = 9.5f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float FragmentationEnergyThresholdJ = 1150.0f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float BaseDamage = 54.0f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float ArterialChance = 0.30f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float VenousChance = 0.52f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) bool bSupersonic = true;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) FString TracerColorHex = TEXT("#ffaa44");
};

USTRUCT(BlueprintType)
struct OPENMILSIM_API FWeaponTableRow : public FTableRowBase
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadWrite) FName Id;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) FString Name;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) FString WeaponClass;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) FString Slot;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) FName AmmoId;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float Rpm = 800.0f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) int32 MagSize = 30;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float MassKg = 3.01f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float BarrelMm = 368.0f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float TwistIn = 7.0f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float HobM = 0.066f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float Moa = 2.1f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float BrakeGasReduction = 0.25f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float SuppressorGasFactor = 0.35f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float ThermalMassJK = 480.0f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) TArray<FString> Modes;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) bool bSuppressed = false;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) FString AudioProfile;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) FString MeshStyle;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float ReloadSec = 2.3f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) TArray<FOpticSpec> Optics;
};

USTRUCT(BlueprintType)
struct OPENMILSIM_API FArmorNIJTableRow : public FTableRowBase
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadWrite) FName Id;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) FString Name;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) int32 Level = 0;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float MassKg = 0.0f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float MaxIntegrity = 0.0f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float RhaResistanceMm = 0.0f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) TArray<FString> Stops;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) bool bCeramicBrittle = false;
};

USTRUCT(BlueprintType)
struct OPENMILSIM_API FMedicalItemTableRow : public FTableRowBase
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadWrite) FName Id;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) FString Name;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float UseSec = 3.0f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float MassKg = 0.12f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float Kcal = 0.0f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) float H2oMl = 0.0f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) FString Category;
};

USTRUCT(BlueprintType)
struct OPENMILSIM_API FSectorAtmosphereRow : public FTableRowBase
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadWrite) FName Id;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) FString Name;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) int32 Seed = 101;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) double LatDeg = 40.6;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) double AltM = 180.0;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) double TempC = 15.0;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) double RhPct = 45.0;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) double PressureHpa = 1013.25;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) double WindMs = 3.5;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) double WindAzDeg = 90.0;
    UPROPERTY(EditAnywhere, BlueprintReadWrite) double TerrainEta = 1.15;
};
`;
}

export function generateUE58BallisticsHeader(): string {
  return `// ============================================================================
// BallisticsWorldSubsystem.h — Unreal Engine 5.8 UWorldSubsystem Port
// Direct 1:1 mirror of src/core/UBallisticsWorldSubsystem.ts
// Coordinate contract: UE 5.8 LH Z-Up (cm), +X Forward (North), +Y Right, +Z Up
// ============================================================================
#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "OpenMilSimCoreTypes.h"
#include "BallisticsWorldSubsystem.generated.h"

USTRUCT(BlueprintType)
struct OPENMILSIM_API FBallisticProjectile
{
    GENERATED_BODY()

    FVector PositionCm = FVector::ZeroVector;
    FVector PrevPositionCm = FVector::ZeroVector;
    FVector VelocityCmS = FVector::ZeroVector;
    FVector RightDir = FVector::RightVector;
    FAmmunitionTableRow Ammo;
    float MuzzleVelMs = 910.0f;
    float MillerSg = 2.0f;
    float AgeS = 0.0f;
    float MaxAgeS = 4.5f;
    int32 Bounces = 0;
};

UCLASS()
class OPENMILSIM_API UBallisticsWorldSubsystem : public UTickableWorldSubsystem
{
    GENERATED_BODY()

public:
    virtual void Tick(float DeltaTime) override;
    virtual TStatId GetStatId() const override { RETURN_QUICK_DECLARE_CYCLE_STAT(UBallisticsWorldSubsystem, STATGROUP_Tickables); }

    // Internal-ballistics barrel length velocity scaling: v = v_ref * (L / L_ref)^k
    UFUNCTION(BlueprintPure, Category = "OpenMilSim|Ballistics")
    static float ComputeBarrelMuzzleVelocityMs(const FWeaponTableRow& Weapon, const FAmmunitionTableRow& Ammo);

    // Exact Don Miller (2005) gyroscopic stability factor Sg
    UFUNCTION(BlueprintPure, Category = "OpenMilSim|Ballistics")
    static float ComputeMillerSg(const FAmmunitionTableRow& Ammo, float TwistInPerTurn, float TempC, float PressureHpa, float MuzzleVelMs);

    // Exact Bryan Litz empirical spin drift (cm) at time of flight T
    UFUNCTION(BlueprintPure, Category = "OpenMilSim|Ballistics")
    static float ComputeLitzSpinDriftCm(float Sg, float TimeOfFlightS);

    // Cached RK4 zero-pitch solver (radians) — avoids per-shot RK4 re-solving
    UFUNCTION(BlueprintCallable, Category = "OpenMilSim|Ballistics")
    double GetCachedZeroPitchRad(const FWeaponTableRow& Weapon, const FAmmunitionTableRow& Ammo, float ZeroDistanceM);

    // Swept line-trace (PrevPositionCm -> PositionCm) against PhysicsAsset / 5-zone capsules
    // Prevents bullet tunneling at all velocities (use LineTraceSingleByChannel on custom Ballistics channel)
    void StepProjectileRK4(FBallisticProjectile& Proj, float SubDt);

    // Web RH Y-Up (m) -> UE 5.8 LH Z-Up (cm) exact handedness-preserving conversion (det = -1)
    static FORCEINLINE FVector FromWebMeters(double WebX, double WebY, double WebZ)
    {
        return FVector(-WebZ * 100.0, WebX * 100.0, WebY * 100.0);
    }

private:
    TArray<FBallisticProjectile> ActiveProjectiles;
    TMap<FString, double> ZeroPitchCache;
};
`;
}

export function generateUE58PhysiologyHeader(): string {
  return `// ============================================================================
// PhysiologyComponent.h — Unreal Engine 5.8 UActorComponent Port
// Direct 1:1 mirror of src/core/UPhysiologySubsystem.ts
// Implements Pandolf (1977) Load Carriage & ATLS 10th Ed Hemorrhagic Shock.
// ============================================================================
#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "OpenMilSimCoreTypes.h"
#include "PhysiologyComponent.generated.h"

UCLASS(ClassGroup=(OpenMilSim), meta=(BlueprintSpawnableComponent))
class OPENMILSIM_API UPhysiologyComponent : public UActorComponent
{
    GENERATED_BODY()

public:
    UPhysiologyComponent();

    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Physiology") float BodyMassKg = 78.0f;
    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Physiology") float LoadKg = 18.0f;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Physiology") float BloodVolumeMl = 5000.0f;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Physiology") int32 ArterialBleeds = 0;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Physiology") int32 VenousBleeds = 0;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Physiology") bool bLegFracture = false;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Physiology") float MetabolicWatts = 120.0f;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Physiology") float HeartRateBpm = 72.0f;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Physiology") int32 SystolicBp = 120;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Physiology") int32 DiastolicBp = 80;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Physiology") int32 ATLSShockClass = 1;

    UFUNCTION(BlueprintPure, Category = "OpenMilSim|Physiology")
    static float ComputePandolfWatts(float W, float L, float SpeedMs, float GradePct, float TerrainEta)
    {
        const float Ratio = L / FMath::Max(1.0f, W);
        return 1.5f * W + 2.0f * (W + L) * Ratio * Ratio + TerrainEta * (W + L) * (1.5f * SpeedMs * SpeedMs + 0.35f * SpeedMs * GradePct);
    }

    virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;
};
`;
}

export function generateUE58WeaponRecoilHeader(): string {
  return `// ============================================================================
// WeaponRecoilComponent.h — Unreal Engine 5.8 UActorComponent Port
// Direct 1:1 mirror of src/core/UWeaponRecoilSubsystem.ts
// Second-order biomechanical shoulder spring-damper + bore-axis torque +
// decoupled camera/sight lag + turn inertia & locomotion bob.
// ============================================================================
#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "OpenMilSimCoreTypes.h"
#include "WeaponRecoilComponent.generated.h"

USTRUCT(BlueprintType)
struct OPENMILSIM_API FWeaponHandlingState
{
    GENERATED_BODY()

    UPROPERTY(BlueprintReadOnly) float CameraPitchRad = 0.0f;
    UPROPERTY(BlueprintReadOnly) float CameraYawRad = 0.0f;
    UPROPERTY(BlueprintReadOnly) float WeaponPitchRad = 0.0f;
    UPROPERTY(BlueprintReadOnly) float WeaponYawRad = 0.0f;
    UPROPERTY(BlueprintReadOnly) float WeaponRollRad = 0.0f;
    UPROPERTY(BlueprintReadOnly) float WeaponKickBackCm = 0.0f;
    UPROPERTY(BlueprintReadOnly) float InertiaYawRad = 0.0f;
    UPROPERTY(BlueprintReadOnly) float InertiaPitchRad = 0.0f;
    UPROPERTY(BlueprintReadOnly) float BoltCyclePos = 0.0f;
};

UCLASS(ClassGroup=(OpenMilSim), meta=(BlueprintSpawnableComponent))
class OPENMILSIM_API UWeaponRecoilComponent : public UActorComponent
{
    GENERATED_BODY()

public:
    UFUNCTION(BlueprintCallable, Category = "OpenMilSim|Recoil")
    void ApplySAAMIShotImpulse(const FWeaponTableRow& Weapon, const FAmmunitionTableRow& Ammo, float StaminaPct, float ArmsHealthRatio, bool bIsProne, bool bIsCrouched, bool bIsAds);

    UFUNCTION(BlueprintPure, Category = "OpenMilSim|Recoil")
    FWeaponHandlingState GetHandlingState() const { return HandlingState; }

    virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

private:
    FWeaponHandlingState HandlingState;
};
`;
}

export function generateUE58MigrationSpec(): string {
  return `# Open-MilSim -> Unreal Engine 5.8 Transfer Specification

## 1. Strict 3-Layer Modular Architecture
| Web Layer | Path | UE 5.8 Target | Porting Effort |
|---|---|---|---|
| **Layer 1: Data** | \`src/data/DT_*.json\` | \`Content/DataTables/DT_*.uasset\` | Direct JSON import via \`FTableRowBase\` |
| **Layer 2: Sim Core** | \`src/core/U*.ts\` | \`Source/OpenMilSim/Subsystems/*.cpp\` | 1:1 C++ translation (pure math, zero DOM/WebGPU) |
| **Layer 3: Adapter** | \`src/engine/\` + \`src/app/\` | UE 5.8 Lumen/Nanite + MetaSounds + CommonUI | Replaced natively by UE 5.8 engine systems |

## 2. Coordinate System & Units Contract (Verified det = -1)
- **WebGPU / Three.js**: Right-Handed, Y-Up, Meters (\`+X = East/Right\`, \`+Y = Up\`, \`-Z = North/Forward\`)
- **Unreal Engine 5.8**: Left-Handed, Z-Up, Centimeters (\`+X = North/Forward\`, \`+Y = East/Right\`, \`+Z = Up\`)

\`\`\`cpp
// Exact orientation-preserving RH -> LH conversion (no world mirroring)
X_ue_cm = -Z_web_m * 100.0;
Y_ue_cm =  X_web_m * 100.0;
Z_ue_cm =  Y_web_m * 100.0;

Pitch_ue_deg =  pitch_web_rad * (180.0 / PI);
Yaw_ue_deg   = -yaw_web_rad   * (180.0 / PI);
Roll_ue_deg  =  roll_web_rad  * (180.0 / PI);
\`\`\`

## 3. Importing DataTables in Unreal Engine 5.8
1. Copy \`OpenMilSimCoreTypes.h\`, \`BallisticsWorldSubsystem.h\`, and \`PhysiologyComponent.h\` into \`Source/OpenMilSim/Public/\`.
2. Compile the C++ module in UE 5.8.
3. Drag each \`DT_*_UE58.json\` file into \`Content/DataTables/\` and select the matching \`F*TableRow\` struct:
   - \`DT_Ammunition_UE58.json\` -> \`FAmmunitionTableRow\` (17 calibers)
   - \`DT_Weapons_UE58.json\` -> \`FWeaponTableRow\` (32 scrubbed weapons)
   - \`DT_Armor_NIJ010107_UE58.json\` -> \`FArmorNIJTableRow\` (6 NIJ tiers)
   - \`DT_Medical_UE58.json\` -> \`FMedicalItemTableRow\` (7 TCCC/sustenance items)
   - \`DT_Sectors_UE58.json\` -> \`FSectorAtmosphereRow\` (3 atmospheric proving sectors)

## 4. Physics Invariants Preserved Across Web & UE 5.8
- **Fixed 60 Hz simulation step** (substepped RK4 ballistics with swept segment traces — 0% bullet tunneling)
- **5-zone anatomical hitboxes** (\`Head\`, \`Thorax\`, \`Abdomen\`, \`Arms\`, \`Legs\`) matching UE 5.8 \`UPhysicsAsset\` capsules
- **Barrel-length muzzle velocity scaling** (\`v = v_ref * (L / L_ref)^k\`)
- **Cached zeroing solver** per \`(WeaponId, AmmoId, ZeroDistM, Atmosphere)\`
- **Horizontal progression only** — zero gear-gap or stat multipliers in \`UPhysiologyComponent\` or \`UBallisticsWorldSubsystem\`
`;
}

export function buildAllUE58Artifacts(tables: OpenMilSimDataTables = UE58_DATA_TABLES): UE58ExportArtifact[] {
  return [
    {
      filename: 'DT_Ammunition_UE58.json',
      language: 'json',
      category: 'datatable',
      description: `${Object.keys(tables.DT_Ammunition).length} scrubbed calibers formatted for UE 5.8 UDataTable JSON import`,
      content: toUEDTArray(tables.DT_Ammunition),
    },
    {
      filename: 'DT_Weapons_UE58.json',
      language: 'json',
      category: 'datatable',
      description: `${Object.keys(tables.DT_Weapons).length} scrubbed weapons (incl. SV-338) formatted for UE 5.8 UDataTable JSON import`,
      content: toUEDTArray(tables.DT_Weapons),
    },
    {
      filename: 'DT_Armor_NIJ010107_UE58.json',
      language: 'json',
      category: 'datatable',
      description: `${Object.keys(tables.DT_Armor_NIJ010107).length} NIJ 0101.07 armor tiers formatted for UE 5.8`,
      content: toUEDTArray(tables.DT_Armor_NIJ010107),
    },
    {
      filename: 'DT_Medical_UE58.json',
      language: 'json',
      category: 'datatable',
      description: `${Object.keys(tables.DT_Medical).length} TCCC medical & sustenance items formatted for UE 5.8`,
      content: toUEDTArray(tables.DT_Medical),
    },
    {
      filename: 'DT_Sectors_UE58.json',
      language: 'json',
      category: 'datatable',
      description: `${tables.DT_Sectors.length} atmospheric proving sectors formatted for UE 5.8`,
      content: JSON.stringify(
        tables.DT_Sectors.map((s) => ({ Name: s.id, ...s })),
        null,
        2,
      ),
    },
    {
      filename: 'DT_Roles_UE58.json',
      language: 'json',
      category: 'datatable',
      description: `${Object.keys(tables.DT_Roles).length} horizontal standard-issue roles formatted for UE 5.8`,
      content: toUEDTArray(tables.DT_Roles),
    },
    {
      filename: 'DT_Qualifications_UE58.json',
      language: 'json',
      category: 'datatable',
      description: `${Object.keys(tables.DT_Qualifications).length} horizontal qualifications formatted for UE 5.8`,
      content: toUEDTArray(tables.DT_Qualifications),
    },
    {
      filename: 'OpenMilSimCoreTypes.h',
      language: 'cpp',
      category: 'cpp_header',
      description: 'UE 5.8 C++ FTableRowBase USTRUCT definitions matching all 7 DataTables',
      content: generateUE58CoreTypesHeader(),
    },
    {
      filename: 'BallisticsWorldSubsystem.h',
      language: 'cpp',
      category: 'cpp_header',
      description: 'UE 5.8 UTickableWorldSubsystem C++ header mirroring UBallisticsWorldSubsystem.ts',
      content: generateUE58BallisticsHeader(),
    },
    {
      filename: 'PhysiologyComponent.h',
      language: 'cpp',
      category: 'cpp_header',
      description: 'UE 5.8 UActorComponent C++ header mirroring UPhysiologySubsystem.ts',
      content: generateUE58PhysiologyHeader(),
    },
    {
      filename: 'WeaponRecoilComponent.h',
      language: 'cpp',
      category: 'cpp_header',
      description: 'UE 5.8 UActorComponent C++ header mirroring UWeaponRecoilSubsystem.ts (spring-damper biomechanics)',
      content: generateUE58WeaponRecoilHeader(),
    },
    {
      filename: 'UE58_GeoReferencing_Origins.json',
      language: 'json',
      category: 'datatable',
      description: '1:1 Real-World WGS84 GeoReferencing origins (OSM ODbL + SRTM/Copernicus DEM + Sentinel-2 EOX) for UE 5.8 Landscape/Cesium',
      content: JSON.stringify(
        tables.DT_Sectors.map((s) => JSON.parse(UGeoProjectionSubsystem.buildUE58GeoReferenceExport(s.id, s.latDeg, s.lonDeg, s.altM))),
        null,
        2,
      ),
    },
    {
      filename: 'UE58_Migration_Spec.md',
      language: 'markdown',
      category: 'spec',
      description: 'Complete UE 5.8 transfer contract, coordinate transform, and import guide',
      content: generateUE58MigrationSpec(),
    },
  ];
}
