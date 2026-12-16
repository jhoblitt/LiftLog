# Plaintext Export

LiftLog can export your data as plaintext CSV or JSON files.
These exports must NOT be used as a backup mechanism, as LiftLog cannot read these plaintext exports.

To create an export, simply navigate to `Settings -> Export, Backup, and Restore -> Plaintext Export`.
Here, you can export a CSV or JSON file which contains your workout data. Sets which have not been completed are not included in the export.
![Excluded Fields](./img/includedexcludedplaintext.png)

An example of the produced CSV. `Side` is `left` or `right` for an exercise logged one side at a time, and empty otherwise:

```csv
SessionId,Timestamp,Exercise,Weight,WeightUnit,Reps,TargetReps,Notes,Side
b59ab47f-8955-4a23-afa3-5d472dacc575,2024-10-16T10:45:06,Incline Dumbbell Bench Press,60,kg,8,8,,
8b929966-2426-4cbf-b678-ac8e811c8b2b,2024-10-16T10:44:39,Bench Press,67.5,kg,12,12,,
8b929966-2426-4cbf-b678-ac8e811c8b2b,2024-10-16T10:44:38,Bench Press,67.5,kg,12,12,,
8b929966-2426-4cbf-b678-ac8e811c8b2b,2024-10-16T10:44:38,Bench Press,67.5,kg,12,12,,
95bf84cb-1f11-4d51-ba6e-a4c3f1e40b08,2024-10-16T10:43:50,Pull-ups,84,kg,8,8,,
95bf84cb-1f11-4d51-ba6e-a4c3f1e40b08,2024-10-16T10:43:50,Pull-ups,84,kg,7,8,,
9c67f65a-3099-4d6b-b04d-428ce386f61d,2024-10-16T10:43:41,Squats,97.5,kg,8,8,,
9c67f65a-3099-4d6b-b04d-428ce386f61d,2024-10-16T10:43:41,Squats,97.5,kg,8,8,,
1d0c6a2e-7f3b-4c55-9a8e-2b6f0e4d9c11,2024-10-16T10:42:10,Lat Pulldown,30,kg,12,12,,left
1d0c6a2e-7f3b-4c55-9a8e-2b6f0e4d9c11,2024-10-16T10:42:40,Lat Pulldown,27.5,kg,12,12,,right
```
