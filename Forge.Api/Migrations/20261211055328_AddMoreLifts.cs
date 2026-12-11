using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Forge.Api.Migrations
{
    /// <inheritdoc />
    public partial class AddMoreLifts : Migration
    {
        // The new built-ins, as SQL rows of (Name, MuscleGroup), added the way AddLiftLibrary added its own.
        private const string Lifts = """
            (N'Incline Chest Press (Machine)', N'Chest'),
            (N'Incline Fly (Dumbbell)', N'Chest'),
            (N'Low to High Fly (Cable)', N'Chest'),
            (N'High to Low Fly (Cable)', N'Chest'),
            (N'Decline Bench Press (Dumbbell)', N'Chest'),
            (N'Decline Push Up', N'Chest'),
            (N'Incline Push Up', N'Chest'),
            (N'Chest Dip', N'Chest'),
            (N'Pullover (Dumbbell)', N'Chest'),
            (N'Lat Pulldown (Machine)', N'Back'),
            (N'Close Grip Lat Pulldown (Cable)', N'Back'),
            (N'Reverse Grip Lat Pulldown (Cable)', N'Back'),
            (N'Assisted Pull Up (Machine)', N'Back'),
            (N'Pull Up (Band)', N'Back'),
            (N'Pendlay Row (Barbell)', N'Back'),
            (N'Chest Supported Row (Dumbbell)', N'Back'),
            (N'Seated Row (Machine)', N'Back'),
            (N'Shrug (Barbell)', N'Back'),
            (N'Shrug (Dumbbell)', N'Back'),
            (N'Rack Pull (Barbell)', N'Back'),
            (N'Back Extension', N'Back'),
            (N'Walking Lunge', N'Legs'),
            (N'Reverse Lunge (Dumbbell)', N'Legs'),
            (N'Lunge (Barbell)', N'Legs'),
            (N'Split Squat (Dumbbell)', N'Legs'),
            (N'Pistol Squat', N'Legs'),
            (N'Goblet Squat (Kettlebell)', N'Legs'),
            (N'Box Squat (Barbell)', N'Legs'),
            (N'Jump Squat', N'Legs'),
            (N'Box Jump', N'Legs'),
            (N'Stiff Leg Deadlift (Barbell)', N'Legs'),
            (N'Single Leg Romanian Deadlift (Dumbbell)', N'Legs'),
            (N'Good Morning (Barbell)', N'Legs'),
            (N'Nordic Curl', N'Legs'),
            (N'Seated Leg Curl (Machine)', N'Legs'),
            (N'Glute Kickback (Cable)', N'Legs'),
            (N'Hip Adduction (Machine)', N'Legs'),
            (N'Hip Abduction (Band)', N'Legs'),
            (N'Lateral Walk (Band)', N'Legs'),
            (N'Side Lying Hip Abduction', N'Legs'),
            (N'Calf Raise', N'Legs'),
            (N'Calf Raise (Dumbbell)', N'Legs'),
            (N'Calf Raise (Barbell)', N'Legs'),
            (N'Push Press (Barbell)', N'Shoulders'),
            (N'Landmine Press (Barbell)', N'Shoulders'),
            (N'Shoulder Press (Kettlebell)', N'Shoulders'),
            (N'Pike Push Up', N'Shoulders'),
            (N'Handstand Push Up', N'Shoulders'),
            (N'Front Raise (Dumbbell)', N'Shoulders'),
            (N'Front Raise (Cable)', N'Shoulders'),
            (N'Front Raise (Barbell)', N'Shoulders'),
            (N'Lateral Raise (Machine)', N'Shoulders'),
            (N'Lateral Raise (Band)', N'Shoulders'),
            (N'Upright Row (Dumbbell)', N'Shoulders'),
            (N'Upright Row (Cable)', N'Shoulders'),
            (N'Reverse Pec Deck (Machine)', N'Shoulders'),
            (N'Rear Delt Fly (Cable)', N'Shoulders'),
            (N'Pull Apart (Band)', N'Shoulders'),
            (N'Incline Curl (Dumbbell)', N'Arms'),
            (N'Bayesian Curl (Cable)', N'Arms'),
            (N'Drag Curl (Barbell)', N'Arms'),
            (N'Preacher Curl (Dumbbell)', N'Arms'),
            (N'Preacher Curl (Machine)', N'Arms'),
            (N'Spider Curl (Dumbbell)', N'Arms'),
            (N'Concentration Curl (Dumbbell)', N'Arms'),
            (N'Bicep Curl (Machine)', N'Arms'),
            (N'Bicep Curl (Band)', N'Arms'),
            (N'Hammer Curl (Cable)', N'Arms'),
            (N'Cross Body Hammer Curl (Dumbbell)', N'Arms'),
            (N'Reverse Curl (Barbell)', N'Arms'),
            (N'Overhead Triceps Extension (Barbell)', N'Arms'),
            (N'Rope Pushdown (Cable)', N'Arms'),
            (N'Single Arm Pushdown (Cable)', N'Arms'),
            (N'Triceps Pushdown (Band)', N'Arms'),
            (N'Reverse Grip Pushdown (Cable)', N'Arms'),
            (N'Skullcrusher (Dumbbell)', N'Arms'),
            (N'Triceps Extension (Machine)', N'Arms'),
            (N'Triceps Kickback (Dumbbell)', N'Arms'),
            (N'Triceps Kickback (Cable)', N'Arms'),
            (N'Assisted Dip (Machine)', N'Arms'),
            (N'Bench Dip', N'Arms'),
            (N'Diamond Push Up', N'Arms'),
            (N'Wrist Curl (Barbell)', N'Arms'),
            (N'Wrist Curl (Dumbbell)', N'Arms'),
            (N'Reverse Wrist Curl (Barbell)', N'Arms'),
            (N'Dead Hang', N'Arms'),
            (N'Plank', N'Core'),
            (N'Side Plank', N'Core'),
            (N'Dead Bug', N'Core'),
            (N'Sit Up', N'Core'),
            (N'V Up', N'Core'),
            (N'Reverse Crunch', N'Core'),
            (N'Bicycle Crunch', N'Core'),
            (N'Crunch (Machine)', N'Core'),
            (N'Lying Leg Raise', N'Core'),
            (N'Hanging Knee Raise', N'Core'),
            (N'Toes to Bar', N'Core'),
            (N'Mountain Climber', N'Core'),
            (N'Side Bend (Dumbbell)', N'Core'),
            (N'Pallof Press (Band)', N'Core'),
            (N'Superman', N'Core'),
            (N'Bird Dog', N'Core'),
            (N'Turkish Get Up (Kettlebell)', N'Core'),
            (N'Stair Climber (Machine)', N'Cardio'),
            (N'Jump Rope', N'Cardio'),
            (N'Swimming', N'Cardio')
            """;

        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            // Plain INSERTs, so they take the next free IDs (see BuiltInExercises), skipping a name a built-in already has.
            migrationBuilder.Sql($"""
                INSERT INTO Exercises (UserId, Name, MuscleGroup)
                SELECT NULL, New.Name, New.MuscleGroup
                FROM (VALUES {Lifts}) AS New (Name, MuscleGroup)
                WHERE NOT EXISTS (SELECT 1 FROM Exercises WHERE UserId IS NULL AND Name = New.Name);
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql($"""
                DELETE FROM Exercises
                WHERE UserId IS NULL AND Name IN (SELECT Name FROM (VALUES {Lifts}) AS New (Name, MuscleGroup));
                """);
        }
    }
}
