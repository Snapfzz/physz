using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.Universal;

// Colour scans are sRGB. Normals, roughness, cover and the backdrop are data.
public sealed class YardImport : AssetPostprocessor
{
    void OnPreprocessTexture()
    {
        if (!assetPath.StartsWith("Assets/Resources/")) return;
        var importer = (TextureImporter)assetImporter;
        bool probe = assetPath.EndsWith(".hdr"), backdrop = assetPath.EndsWith("alps.png");
        importer.sRGBTexture = assetPath.EndsWith("-color.png");
        importer.alphaSource = TextureImporterAlphaSource.None;
        importer.npotScale = TextureImporterNPOTScale.None;
        importer.maxTextureSize = 8192;
        importer.mipmapEnabled = !probe && !backdrop;
        importer.isReadable = probe;
        importer.wrapMode = TextureWrapMode.Repeat;
        importer.filterMode = FilterMode.Trilinear;
        importer.anisoLevel = 8;
        var platform = importer.GetDefaultPlatformTextureSettings();
        platform.format = probe ? TextureImporterFormat.RGBAFloat : TextureImporterFormat.RGBA32;
        importer.SetPlatformTextureSettings(platform);
    }
}

public static class YardBuild
{
    static void Set(Object target, params (string name, object value)[] rows)
    {
        var data = new SerializedObject(target);
        foreach (var (name, value) in rows)
        {
            var field = data.FindProperty(name) ?? throw new System.Exception("Missing setting " + name);
            if (value is bool flag) field.boolValue = flag;
            else if (value is float number) field.floatValue = number;
            else field.intValue = (int)value;
        }
        data.ApplyModifiedPropertiesWithoutUndo();
    }

    public static void Run()
    {
        PlayerSettings.colorSpace = ColorSpace.Linear;
        PlayerSettings.macOS.buildNumber = "1";
        PlayerSettings.runInBackground = true;
        PlayerSettings.defaultScreenWidth = 1600;
        PlayerSettings.defaultScreenHeight = 1000;
        PlayerSettings.fullScreenMode = FullScreenMode.Windowed;
        var film = new Material(Shader.Find("Yard/Film"));
        AssetDatabase.CreateAsset(film, "Assets/Resources/film.mat");
        var renderer = ScriptableObject.CreateInstance<UniversalRendererData>();
        AssetDatabase.CreateAsset(renderer, "Assets/YardRenderer.asset");
        renderer.renderingMode = RenderingMode.Forward;
        renderer.postProcessData = AssetDatabase.LoadAssetAtPath<PostProcessData>(
            "Packages/com.unity.render-pipelines.universal/Runtime/Data/PostProcessData.asset");
        var corners = ScriptableObject.CreateInstance<ScreenSpaceAmbientOcclusion>();
        corners.name = "Corners";
        var response = ScriptableObject.CreateInstance<FullScreenPassRendererFeature>();
        response.name = "Film";
        response.passMaterial = film;
        foreach (var feature in new ScriptableRendererFeature[] {corners, response})
        {
            AssetDatabase.AddObjectToAsset(feature, renderer);
            renderer.rendererFeatures.Add(feature);
        }
        Set(corners, ("m_Settings.Source", 1), ("m_Settings.Intensity", .8f), ("m_Settings.Radius", .3f),
            ("m_Settings.DirectLightingStrength", 0f), ("m_Settings.Samples", 0));
        EditorUtility.SetDirty(renderer);
        var pipeline = UniversalRenderPipelineAsset.Create(renderer);
        AssetDatabase.CreateAsset(pipeline, "Assets/Yard.asset");
        Set(pipeline, ("m_RequireDepthTexture", true), ("m_RequireOpaqueTexture", true), ("m_OpaqueDownsampling", 0),
            ("m_MSAA", 4), ("m_RenderScale", 1.5f), ("m_SoftShadowsSupported", true), ("m_SoftShadowQuality", 3),
            ("m_MainLightShadowmapResolution", 4096), ("m_AdditionalLightShadowsSupported", true),
            ("m_AdditionalLightsShadowmapResolution", 2048), ("m_ShadowDistance", 45f), ("m_ShadowCascadeCount", 4),
            ("m_ColorGradingMode", 1), ("m_ShadowDepthBias", .6f), ("m_ShadowNormalBias", .6f));
        GraphicsSettings.defaultRenderPipeline = pipeline;
        QualitySettings.renderPipeline = null;
        AssetDatabase.SaveAssets();
        const string path = "Assets/Yard.unity";
        var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        new GameObject("Yard").AddComponent<Yard>();
        if (!EditorSceneManager.SaveScene(scene, path)) throw new System.Exception("Scene save failed");
        var report = BuildPipeline.BuildPlayer(new[] {path}, "Build/Yard.app", BuildTarget.StandaloneOSX, BuildOptions.None);
        if (report.summary.result != BuildResult.Succeeded) throw new System.Exception("Build failed");
    }
}
