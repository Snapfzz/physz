using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEditor.Build.Reporting;

public static class BuildCheck
{
    public static void Run()
    {
        const string path = "Assets/Check.unity";
        var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        if (!EditorSceneManager.SaveScene(scene, path)) throw new System.Exception("Scene save failed");
        PlayerSettings.macOS.buildNumber = "1";
        var report = BuildPipeline.BuildPlayer(new[] { path }, "Build/Check.app",
            BuildTarget.StandaloneOSX, BuildOptions.None);
        if (report.summary.result != BuildResult.Succeeded) throw new System.Exception("Build failed");
    }
}
