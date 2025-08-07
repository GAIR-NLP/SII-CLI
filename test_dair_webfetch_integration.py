#!/usr/bin/env python3
"""
集成测试脚本，用于验证 DAIR Web Fetch 工具的功能
"""

import asyncio
import aiohttp
import json
import os
import sys

class DAIRWebFetchIntegrationTest:
    def __init__(self):
        self.base_url = os.getenv('SII_DAIR_BASE_URL', 'http://hk.opensii.ai:8001')
        self.username = os.getenv('SII_DAIR_USERNAME')
        self.password = os.getenv('SII_DAIR_PASSWORD')
        self.auth_token = None
        
    async def authenticate(self, session):
        """认证并获取 token"""
        if not self.username or not self.password:
            print("❌ 错误：未设置 SII_DAIR_USERNAME 和 SII_DAIR_PASSWORD 环境变量")
            return False
            
        print("🔐 正在进行 DAIR 认证...")
        
        auth_data = f"username={self.username}&password={self.password}"
        headers = {'Content-Type': 'application/x-www-form-urlencoded'}
        
        try:
            async with session.post(
                f"{self.base_url}/auth/login",
                data=auth_data,
                headers=headers
            ) as response:
                if response.status == 200:
                    data = await response.json()
                    self.auth_token = data.get('access_token')
                    if self.auth_token:
                        print("✅ DAIR 认证成功")
                        return True
                    else:
                        print("❌ 认证响应中未找到 access_token")
                        return False
                else:
                    error_text = await response.text()
                    print(f"❌ 认证失败: {response.status}, {error_text}")
                    return False
        except Exception as e:
            print(f"❌ 认证时发生错误: {e}")
            return False
    
    async def test_browse_service(self, session):
        """测试网页抓取服务"""
        if not self.auth_token:
            print("❌ 未登录，无法测试网页抓取服务")
            return False
            
        print("🌐 开始测试网页抓取服务...")
        
        # 准备抓取请求
        browse_data = {
            "url": "https://www.python.org"
        }
        
        headers = {
            "Authorization": f"Bearer {self.auth_token}",
            "Content-Type": "application/json"
        }
        
        try:
            async with session.post(
                f"{self.base_url}/engineer/browse",
                json=browse_data,
                headers=headers
            ) as response:
                if response.status == 200:
                    result = await response.json()
                    if result.get("success"):
                        content_length = len(result.get('content', ''))
                        print(f"✅ 网页抓取服务测试成功，内容长度: {content_length}")
                        
                        # 显示内容的前200个字符作为示例
                        content_preview = result.get('content', '')[:200]
                        print(f"📄 内容预览: {content_preview}...")
                        return True
                    else:
                        error_msg = result.get('error', '未知错误')
                        print(f"❌ 网页抓取失败: {error_msg}")
                        return False
                else:
                    error_text = await response.text()
                    print(f"❌ 网页抓取服务测试失败: {response.status}, {error_text}")
                    return False
        except Exception as e:
            print(f"❌ 网页抓取服务测试时发生错误: {e}")
            return False
    
    async def test_multiple_urls(self, session):
        """测试多个 URL 的抓取"""
        if not self.auth_token:
            print("❌ 未登录，无法测试多 URL 抓取")
            return False
            
        print("🔗 开始测试多 URL 抓取...")
        
        test_urls = [
            "https://httpbin.org/json",
            "https://httpbin.org/html"
        ]
        
        headers = {
            "Authorization": f"Bearer {self.auth_token}",
            "Content-Type": "application/json"
        }
        
        successful_fetches = 0
        
        for url in test_urls:
            try:
                browse_data = {"url": url}
                async with session.post(
                    f"{self.base_url}/engineer/browse",
                    json=browse_data,
                    headers=headers
                ) as response:
                    if response.status == 200:
                        result = await response.json()
                        if result.get("success"):
                            successful_fetches += 1
                            print(f"✅ 成功抓取: {url}")
                        else:
                            print(f"❌ 抓取失败: {url} - {result.get('error')}")
                    else:
                        print(f"❌ 抓取失败: {url} - HTTP {response.status}")
            except Exception as e:
                print(f"❌ 抓取 {url} 时发生错误: {e}")
        
        if successful_fetches > 0:
            print(f"✅ 多 URL 抓取测试完成，成功: {successful_fetches}/{len(test_urls)}")
            return True
        else:
            print("❌ 多 URL 抓取测试失败，没有成功抓取任何 URL")
            return False
    
    async def run_all_tests(self):
        """运行所有测试"""
        print("🚀 开始 DAIR Web Fetch 集成测试")
        print("=" * 50)
        
        async with aiohttp.ClientSession() as session:
            # 测试认证
            auth_success = await self.authenticate(session)
            if not auth_success:
                print("❌ 认证失败，终止测试")
                return False
            
            # 测试基本网页抓取
            browse_success = await self.test_browse_service(session)
            
            # 测试多 URL 抓取
            multi_url_success = await self.test_multiple_urls(session)
            
            print("=" * 50)
            print("📊 测试结果总结:")
            print(f"   认证: {'✅ 成功' if auth_success else '❌ 失败'}")
            print(f"   基本抓取: {'✅ 成功' if browse_success else '❌ 失败'}")
            print(f"   多 URL 抓取: {'✅ 成功' if multi_url_success else '❌ 失败'}")
            
            overall_success = auth_success and browse_success and multi_url_success
            print(f"\n🎯 总体结果: {'✅ 所有测试通过' if overall_success else '❌ 部分测试失败'}")
            
            return overall_success

async def main():
    """主函数"""
    print("DAIR Web Fetch 集成测试工具")
    print("确保已设置以下环境变量:")
    print("- SII_DAIR_USERNAME")
    print("- SII_DAIR_PASSWORD")
    print("- SII_DAIR_BASE_URL (可选，默认: http://hk.opensii.ai:8001)")
    print()
    
    test = DAIRWebFetchIntegrationTest()
    success = await test.run_all_tests()
    
    sys.exit(0 if success else 1)

if __name__ == "__main__":
    asyncio.run(main())
