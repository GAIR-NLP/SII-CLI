#!/usr/bin/env python3
"""
🌟 超级炫酷加法计算器 🌟
A fancy and colorful addition calculator with style!
"""

import time
import random

# ANSI color codes for fancy output
class Colors:
    RED = '\033[91m'
    GREEN = '\033[92m'
    YELLOW = '\033[93m'
    BLUE = '\033[94m'
    MAGENTA = '\033[95m'
    CYAN = '\033[96m'
    WHITE = '\033[97m'
    BRIGHT_RED = '\033[91;1m'
    BRIGHT_GREEN = '\033[92;1m'
    BRIGHT_YELLOW = '\033[93;1m'
    BRIGHT_BLUE = '\033[94;1m'
    BRIGHT_MAGENTA = '\033[95;1m'
    BRIGHT_CYAN = '\033[96;1m'
    BRIGHT_WHITE = '\033[97;1m'
    END = '\033[0m'

def print_banner():
    """Print a fancy ASCII art banner."""
    banner = f"""
{Colors.BRIGHT_CYAN}
╔══════════════════════════════════════════════════════════════╗
║                                                              ║
║    {Colors.BRIGHT_YELLOW}██████╗ ███████╗ ██████╗ ██████╗ ███████╗{Colors.BRIGHT_CYAN}    ║
║    {Colors.BRIGHT_YELLOW}██╔══██╗██╔════╝██╔═══██╗██╔══██╗██╔════╝{Colors.BRIGHT_CYAN}    ║
║    {Colors.BRIGHT_YELLOW}██████╔╝█████╗  ██║   ██║██████╔╝█████╗  {Colors.BRIGHT_CYAN}    ║
║    {Colors.BRIGHT_YELLOW}██╔══██╗██╔══╝  ██║   ██║██╔══██╗██╔══╝  {Colors.BRIGHT_CYAN}    ║
║    {Colors.BRIGHT_YELLOW}██║  ██║███████╗╚██████╔╝██║  ██║███████╗{Colors.BRIGHT_CYAN}    ║
║    {Colors.BRIGHT_YELLOW}╚═╝  ╚═╝╚══════╝ ╚═════╝ ╚═╝  ╚═╝╚══════╝{Colors.BRIGHT_CYAN}    ║
║                                                              ║
║            {Colors.BRIGHT_MAGENTA}🚀 超级炫酷加法计算器 v2.0 🚀{Colors.BRIGHT_CYAN}            ║
║            {Colors.BRIGHT_GREEN}✨ Fancy Addition Calculator ✨{Colors.BRIGHT_CYAN}            ║
║                                                              ║
╚══════════════════════════════════════════════════════════════╝
{Colors.END}
"""
    print(banner)

def print_rainbow_text(text):
    """Print text with rainbow colors."""
    colors = [Colors.RED, Colors.YELLOW, Colors.GREEN, Colors.CYAN, Colors.BLUE, Colors.MAGENTA]
    for i, char in enumerate(text):
        color = colors[i % len(colors)]
        print(f"{color}{char}{Colors.END}", end='', flush=True)
        time.sleep(0.03)
    print()

def loading_animation():
    """Show a loading animation."""
    symbols = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']
    for _ in range(20):
        for symbol in symbols:
            print(f"\r{Colors.BRIGHT_YELLOW}计算中... {symbol}{Colors.END}", end='', flush=True)
            time.sleep(0.1)

def binary_add(a, b):
    """Binary addition with visual representation."""
    a_bin = bin(int(a))[2:]
    b_bin = bin(int(b))[2:]
    max_len = max(len(a_bin), len(b_bin))
    
    a_bin = a_bin.zfill(max_len)
    b_bin = b_bin.zfill(max_len)
    
    result = int(a_bin, 2) + int(b_bin, 2)
    result_bin = bin(result)[2:]
    
    print(f"\n{Colors.BRIGHT_BLUE}🔢 二进制加法模式!{Colors.END}")
    print(f"{Colors.CYAN}  {a_bin} ({int(a)}){Colors.END}")
    print(f"{Colors.YELLOW}+ {b_bin} ({int(b)}){Colors.END}")
    print(f"{Colors.WHITE}  {'─' * max_len}{Colors.END}")
    print(f"{Colors.BRIGHT_GREEN}= {result_bin} ({result}){Colors.END}")
    
    return result

def roman_add(a, b):
    """Roman numeral addition."""
    def to_roman(num):
        val = [
            1000, 900, 500, 400,
            100, 90, 50, 40,
            10, 9, 5, 4,
            1
        ]
        syb = [
            "M", "CM", "D", "CD",
            "C", "XC", "L", "XL",
            "X", "IX", "V", "IV",
            "I"
        ]
        roman_num = ''
        i = 0
        while num > 0:
            for _ in range(num // val[i]):
                roman_num += syb[i]
                num -= val[i]
            i += 1
        return roman_num
    
    result = int(a) + int(b)
    
    print(f"\n{Colors.BRIGHT_BLUE}🏛️ 罗马数字加法模式!{Colors.END}")
    print(f"{Colors.CYAN}  {to_roman(int(a))} ({int(a)}){Colors.END}")
    print(f"{Colors.YELLOW}+ {to_roman(int(b))} ({int(b)}){Colors.END}")
    print(f"{Colors.WHITE}  {'─' * 20}{Colors.END}")
    print(f"{Colors.BRIGHT_GREEN}= {to_roman(result)} ({result}){Colors.END}")
    
    return result

def color_mix_add(a, b):
    """Color mixing addition."""
    colors = ['红色', '蓝色', '黄色', '绿色', '紫色', '橙色', '粉色']
    color1 = colors[int(abs(a)) % len(colors)]
    color2 = colors[int(abs(b)) % len(colors)]
    
    mixing_rules = {
        ('红色', '蓝色'): '紫色',
        ('蓝色', '红色'): '紫色',
        ('红色', '黄色'): '橙色',
        ('黄色', '红色'): '橙色',
        ('蓝色', '黄色'): '绿色',
        ('黄色', '蓝色'): '绿色',
    }
    
    mixed_color = mixing_rules.get((color1, color2), f'混合{color1}{color2}')
    
    print(f"\n{Colors.BRIGHT_BLUE}🎨 颜色混合加法模式!{Colors.END}")
    print(f"{Colors.RED}  {color1}{Colors.END}")
    print(f"{Colors.YELLOW}+ {color2}{Colors.END}")
    print(f"{Colors.WHITE}  {'─' * 10}{Colors.END}")
    print(f"{Colors.BRIGHT_GREEN}= {mixed_color}{Colors.END}")
    
    return a + b

def matrix_add(a, b):
    """2x2 matrix addition."""
    import random
    
    # Create 2x2 matrices with the numbers as diagonal elements
    matrix1 = [[int(a), random.randint(1, 10)], [random.randint(1, 10), int(b)]]
    matrix2 = [[int(b), random.randint(1, 10)], [random.randint(1, 10), int(a)]]
    
    result_matrix = [
        [matrix1[0][0] + matrix2[0][0], matrix1[0][1] + matrix2[0][1]],
        [matrix1[1][0] + matrix2[1][0], matrix1[1][1] + matrix2[1][1]]
    ]
    
    print(f"\n{Colors.BRIGHT_BLUE}🔢 矩阵加法模式!{Colors.END}")
    print(f"{Colors.CYAN}  [{matrix1[0][0]}, {matrix1[0][1]}]   [{matrix2[0][0]}, {matrix2[0][1]}]{Colors.END}")
    print(f"{Colors.CYAN}  [{matrix1[1][0]}, {matrix1[1][1]}] + [{matrix2[1][0]}, {matrix2[1][1]}]{Colors.END}")
    print(f"{Colors.WHITE}  {'─' * 35}{Colors.END}")
    print(f"{Colors.BRIGHT_GREEN}= [{result_matrix[0][0]}, {result_matrix[0][1]}]{Colors.END}")
    print(f"{Colors.BRIGHT_GREEN}  [{result_matrix[1][0]}, {result_matrix[1][1]}]{Colors.END}")
    
    return a + b

def time_add(a, b):
    """Time addition."""
    total_seconds = int(abs(a + b) * 3600)  # Convert to seconds
    hours = total_seconds // 3600
    minutes = (total_seconds % 3600) // 60
    seconds = total_seconds % 60
    
    print(f"\n{Colors.BRIGHT_BLUE}⏰ 时间加法模式!{Colors.END}")
    print(f"{Colors.CYAN}  {a} 小时 + {b} 小时{Colors.END}")
    print(f"{Colors.WHITE}  {'─' * 20}{Colors.END}")
    print(f"{Colors.BRIGHT_GREEN}= {hours}小时{minutes}分{seconds}秒{Colors.END}")
    
    return a + b

def random_math_fun(a, b):
    """Random mathematical operation."""
    import random
    import math
    
    operations = [
        ("加法", lambda x, y: x + y, "+"),
        ("减法", lambda x, y: x - y, "-"),
        ("乘法", lambda x, y: x * y, "×"),
        ("除法", lambda x, y: x / y if y != 0 else "∞", "÷"),
        ("幂运算", lambda x, y: x ** y, "^"),
        ("最大值", lambda x, y: max(x, y), "max"),
        ("最小值", lambda x, y: min(x, y), "min"),
        ("平均数", lambda x, y: (x + y) / 2, "avg"),
    ]
    
    op_name, op_func, op_symbol = random.choice(operations)
    
    try:
        result = op_func(a, b)
        print(f"\n{Colors.BRIGHT_BLUE}🎲 随机数学运算: {op_name}!{Colors.END}")
        print(f"{Colors.CYAN}  {a} {op_symbol} {b}{Colors.END}")
        print(f"{Colors.WHITE}  {'─' * 15}{Colors.END}")
        print(f"{Colors.BRIGHT_GREEN}= {result}{Colors.END}")
        
        # Add a fun fact
        facts = [
            f"你知道吗？{a} + {b} = {a + b}",
            f"有趣的是：{a} × {b} = {a * b}",
            f"数学小知识：{a}² + {b}² = {a*a + b*b}",
            f"神奇的事实：{a}! = {math.factorial(int(a)) if a > 0 and a == int(a) else '太大了'}",
            f"数字游戏：{a}和{b}的乘积是{a * b}"
        ]
        print(f"\n{Colors.BRIGHT_YELLOW}💡 {random.choice(facts)}{Colors.END}")
        
        return result
    except:
        return a + b

def add_two_numbers_with_style(a, b):
    """Add two numbers with unexpected fancy presentation."""
    modes = [
        ("普通加法", lambda x, y: x + y),
        ("二进制加法", binary_add),
        ("罗马数字加法", roman_add),
        ("颜色混合加法", color_mix_add),
        ("矩阵加法", matrix_add),
        ("时间加法", time_add),
        ("随机数学运算", random_math_fun),
    ]
    
    # Randomly select a mode
    mode_name, mode_func = random.choice(modes)
    
    print(f"\n{Colors.BRIGHT_BLUE}🎯 当前模式: {mode_name}{Colors.END}")
    print(f"{Colors.BRIGHT_BLUE}🔢 计算对象: {Colors.BRIGHT_CYAN}{a}{Colors.END} {Colors.BRIGHT_YELLOW}&{Colors.END} {Colors.BRIGHT_CYAN}{b}{Colors.END}")
    
    # Show loading animation
    loading_animation()
    
    # Execute the selected mode
    result = mode_func(a, b)
    
    # Fancy result display
    print(f"\r{Colors.BRIGHT_GREEN}✅ 计算完成!{Colors.END}")
    time.sleep(0.5)
    
    print(f"\n{Colors.BRIGHT_WHITE}{'='*60}{Colors.END}")
    print(f"{Colors.BRIGHT_YELLOW}    🎊 最终计算结果 🎊{Colors.END}")
    print(f"{Colors.BRIGHT_WHITE}{'='*60}{Colors.END}")
    print(f"{Colors.CYAN}  输入数字1:   {Colors.BRIGHT_WHITE}{a}{Colors.END}")
    print(f"{Colors.CYAN}  输入数字2:   {Colors.BRIGHT_WHITE}{b}{Colors.END}")
    print(f"{Colors.CYAN}  计算模式:    {Colors.BRIGHT_MAGENTA}{mode_name}{Colors.END}")
    print(f"{Colors.CYAN}  {'─'*50}{Colors.END}")
    print(f"{Colors.BRIGHT_GREEN}  最终结果:   {Colors.BRIGHT_WHITE}{Colors.BRIGHT_YELLOW}{result}{Colors.END}")
    
    # Add some fun commentary
    import random
    comments = [
        f"哇！{a}和{b}的{mode_name}结果是{result}，太神奇了！",
        f"不可思议！通过{mode_name}，我们得到了{result}！",
        f"太棒了！{mode_name}告诉我们答案是{result}！",
        f"令人惊讶！{a}和{b}在{mode_name}下产生了{result}！",
        f"数学真美妙！{mode_name}的结果是{result}！"
    ]
    print(f"\n{Colors.BRIGHT_MAGENTA}💭 {random.choice(comments)}{Colors.END}")
    
    print(f"{Colors.BRIGHT_WHITE}{'='*60}{Colors.END}")
    
    return result

def get_fancy_input(prompt):
    """Get user input with fancy styling."""
    print(f"\n{Colors.BRIGHT_MAGENTA}💫 {prompt}{Colors.END}")
    while True:
        try:
            user_input = input(f"{Colors.BRIGHT_CYAN}➤ {Colors.END}")
            return float(user_input)
        except ValueError:
            print(f"{Colors.BRIGHT_RED}❌ 哎呀！请输入一个有效的数字哦~{Colors.END}")
            time.sleep(0.5)

def show_menu():
    """Show the main menu."""
    print(f"\n{Colors.BRIGHT_BLUE}🎮 主菜单 🎮{Colors.END}")
    print(f"{Colors.BRIGHT_WHITE}{'='*30}{Colors.END}")
    print(f"{Colors.YELLOW}  1. {Colors.END}{Colors.CYAN}开始加法计算{Colors.END}")
    print(f"{Colors.YELLOW}  2. {Colors.END}{Colors.CYAN}查看随机示例{Colors.END}")
    print(f"{Colors.YELLOW}  3. {Colors.END}{Colors.CYAN}关于本程序{Colors.END}")
    print(f"{Colors.YELLOW}  4. {Colors.END}{Colors.RED}退出程序{Colors.END}")
    print(f"{Colors.BRIGHT_WHITE}{'='*30}{Colors.END}")

def show_about():
    """Show about information."""
    print(f"\n{Colors.BRIGHT_GREEN}🌟 关于本程序 🌟{Colors.END}")
    print(f"{Colors.BRIGHT_WHITE}{'='*40}{Colors.END}")
    print(f"{Colors.CYAN}  程序名称: {Colors.BRIGHT_YELLOW}超级炫酷加法计算器{Colors.END}")
    print(f"{Colors.CYAN}  版本:     {Colors.BRIGHT_WHITE}v2.0{Colors.END}")
    print(f"{Colors.CYAN}  作者:     {Colors.BRIGHT_MAGENTA}AI Assistant{Colors.END}")
    print(f"{Colors.CYAN}  功能:     {Colors.BRIGHT_WHITE}用最炫酷的方式做加法!{Colors.END}")
    print(f"{Colors.BRIGHT_WHITE}{'='*40}{Colors.END}")
    input(f"\n{Colors.BRIGHT_YELLOW}按回车键继续...{Colors.END}")

def random_example():
    """Show a random calculation example."""
    num1 = random.randint(1, 100)
    num2 = random.randint(1, 100)
    print(f"\n{Colors.BRIGHT_MAGENTA}🎲 随机示例计算 🎲{Colors.END}")
    add_two_numbers_with_style(num1, num2)
    input(f"\n{Colors.BRIGHT_YELLOW}按回车键继续...{Colors.END}")

def main():
    """Main function with fancy interface."""
    # Clear screen (works on most terminals)
    print('\033c', end='')
    
    print_banner()
    
    # Welcome message with rainbow effect
    welcome_text = "欢迎来到超级炫酷加法计算器!"
    print_rainbow_text(welcome_text)
    
    time.sleep(1)
    
    while True:
        show_menu()
        
        try:
            choice = input(f"\n{Colors.BRIGHT_CYAN}请选择操作 (1-4): {Colors.END}")
            
            if choice == '1':
                print(f"\n{Colors.BRIGHT_GREEN}🚀 开始加法计算! 🚀{Colors.END}")
                num1 = get_fancy_input("请输入第一个数字:")
                num2 = get_fancy_input("请输入第二个数字:")
                add_two_numbers_with_style(num1, num2)
                input(f"\n{Colors.BRIGHT_YELLOW}按回车键继续...{Colors.END}")
                
            elif choice == '2':
                random_example()
                
            elif choice == '3':
                show_about()
                
            elif choice == '4':
                print(f"\n{Colors.BRIGHT_RED}👋 感谢使用超级炫酷加法计算器!{Colors.END}")
                print_rainbow_text("再见!")
                break
                
            else:
                print(f"{Colors.BRIGHT_RED}❌ 无效选择，请重新输入!{Colors.END}")
                time.sleep(1)
                
        except KeyboardInterrupt:
            print(f"\n\n{Colors.BRIGHT_RED}🛑 程序被用户中断{Colors.END}")
            break
        except Exception as e:
            print(f"\n{Colors.BRIGHT_RED}💥 发生错误: {e}{Colors.END}")
            time.sleep(2)

if __name__ == "__main__":
    main()